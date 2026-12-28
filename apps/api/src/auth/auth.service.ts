import { randomUUID } from 'node:crypto';
import {
  ApiErrorCode,
  authResponseSchema,
  type AcceptRulesRequest,
  type AuthPrincipal,
  type LoginRequest,
  type OnboardingRequest,
  type RegisterRequest,
  type User as ContractUser,
  type LegalDocumentsResponse,
  type ServiceRulesResponse,
} from '@bidplace/contracts';
import {
  ConflictException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AuthAbuseService,
  lockAuthAbuse,
  type ChallengeContext,
} from '../antifraud';
import { SERVER_ENV, type ServerEnv } from '../core/config';
import {
  PrismaService,
  isPrismaUniqueConstraintError,
  prismaUniqueTargets,
  runTradeMutation,
} from '../core/database';
import { parseUserStatus } from '../core/contracts';
import { AppException } from '../core/errors';
import { PasswordHasherService } from './password-hasher.service';
import {
  authCredentialsSelect,
  authUserContractSelect,
  type AuthCredentialsRecord,
  toContractUser,
} from './auth.mapper';
import {
  readPublishedLegalDocuments,
  readPublishedTradeRules,
} from './legal-documents';
import {
  registrationEvidence,
  requireRegistrationVersion,
} from './legal-acceptance';
import type { ProviderIdentity } from './auth-flow-state';

export const normalizeAuthEmail = (email: string): string =>
  email.trim().toLowerCase();
export type RegistrationProof = ChallengeContext & {
  purpose: 'REGISTER_EMAIL';
  challengeId: string;
};
export interface AuthSessionResult {
  sessionVersion: number;
  user: ContractUser;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly abuse: AuthAbuseService,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
  ) {}

  async register(
    input: RegisterRequest,
    proof: RegistrationProof,
  ): Promise<AuthSessionResult> {
    const version = requireRegistrationVersion(input.legal);
    const email = normalizeAuthEmail(input.email);
    this.abuse.assertRegistrationEmail(email);
    const passwordHash = await this.passwordHasher.hash(input.password);
    return this.createAccount({
      email,
      slug: input.slug,
      passwordHash,
      version,
      proof,
    });
  }

  // Identity and authoritative email proof originate in the server-side verified provider continuation only.
  async registerFromProvider(
    input: OnboardingRequest,
    identity: ProviderIdentity,
    proof?: RegistrationProof,
  ): Promise<AuthSessionResult> {
    const version = requireRegistrationVersion(input.legal);
    const email = normalizeAuthEmail(input.email);
    this.abuse.assertRegistrationEmail(email);
    if (!proof && identity.emailProof !== email)
      throw new UnauthorizedException('Email proof required');
    return this.createAccount({
      email,
      slug: input.slug,
      passwordHash: null,
      version,
      identity,
      ...(proof ? { proof } : {}),
    });
  }

  private async createAccount(input: {
    email: string;
    slug: string;
    passwordHash: string | null;
    version: string;
    identity?: ProviderIdentity;
    proof?: RegistrationProof;
  }): Promise<AuthSessionResult> {
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        if (input.proof) {
          if (
            input.proof.purpose !== 'REGISTER_EMAIL' ||
            normalizeAuthEmail(input.proof.email) !== input.email
          )
            throw new UnauthorizedException('Email proof required');
          const consumed = await this.abuse.consumeVerifiedChallenge(
            tx,
            input.proof,
          );
          if (consumed.email !== input.email || consumed.userId !== null)
            throw new UnauthorizedException('Email proof required');
        } else if (input.identity?.emailProof !== input.email) {
          throw new UnauthorizedException('Email proof required');
        }
        return tx.user.create({
          data: {
            email: input.email,
            slug: input.slug,
            passwordHash: input.passwordHash,
            emailVerifiedAt: new Date(),
            legalAcceptances: {
              create: registrationEvidence(input.version, randomUUID()),
            },
            ...(input.identity
              ? {
                  externalIdentities: {
                    create: {
                      provider: input.identity.provider,
                      issuer: input.identity.issuer,
                      subject: input.identity.subject,
                    },
                  },
                }
              : {}),
          },
          select: authCredentialsSelect,
        });
      });
      return this.toSession(user);
    } catch (error) {
      if (!isPrismaUniqueConstraintError(error)) throw error;
      if (
        prismaUniqueTargets(error).some((target) =>
          /(^|_)slug($|_)/.test(target),
        )
      ) {
        throw new ConflictException({
          code: ApiErrorCode.CONFLICT,
          message: 'Nickname is already taken',
          details: { reason: 'slug_taken' },
        });
      }
      throw new ConflictException(
        'Account already exists; sign in and link the provider explicitly',
      );
    }
  }

  async slugAvailability(slug: string): Promise<{ available: boolean }> {
    const existing = await this.prisma.user.findUnique({
      where: { slug },
      select: { id: true },
    });
    return { available: existing === null };
  }

  async claimSlug(
    auth: AuthPrincipal,
    slug: string,
  ): Promise<{ slug: string }> {
    try {
      const updated = await this.prisma.user.updateMany({
        where: {
          id: auth.sub,
          status: 'ACTIVE',
          sessionVersion: auth.sessionVersion,
          slug: null,
        },
        data: { slug },
      });
      if (updated.count === 1) return { slug };
    } catch (error) {
      if (!isPrismaUniqueConstraintError(error)) throw error;
      const current = await this.storedSlug(auth);
      if (current) return { slug: current };
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: 'Nickname is already taken',
        details: { reason: 'slug_taken' },
      });
    }
    const current = await this.storedSlug(auth);
    if (!current) throw new UnauthorizedException('User not found');
    return { slug: current };
  }

  async login(
    input: LoginRequest & { ip?: string },
  ): Promise<AuthSessionResult> {
    const email = normalizeAuthEmail(input.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: authCredentialsSelect,
    });
    let passwordAccepted = false;
    const decision = await this.abuse.assessLogin({
      email,
      ip: input.ip ?? 'unknown',
      passwordAccepted: async () => {
        if (user?.passwordHash && parseUserStatus(user.status, user.id) === 'active') {
          passwordAccepted = await this.passwordHasher.verify(user.passwordHash, input.password);
        } else {
          await this.passwordHasher.verify(await this.passwordHasher.dummyHash(), input.password);
        }
        return passwordAccepted;
      },
      turnstileToken: input.turnstileToken,
    });
    if (decision.outcome === 'paused')
      throw new AppException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: ApiErrorCode.LOGIN_PAUSED,
        message: 'Login pause is active',
        details: {
          pausedUntil: decision.pausedUntil.toISOString(),
          serverNow: new Date().toISOString(),
        },
      });
    if (decision.outcome === 'turnstile_required')
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        code: ApiErrorCode.TURNSTILE_REQUIRED,
        message: 'Turnstile token is required',
      });
    if (decision.outcome === 'turnstile_rejected')
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        code: ApiErrorCode.TURNSTILE_FAILED,
        message: 'Turnstile verification failed',
      });
    if (decision.outcome === 'turnstile_unavailable')
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: ApiErrorCode.TURNSTILE_UNAVAILABLE,
        message: 'Turnstile verification is unavailable',
      });
    if (decision.outcome !== 'accepted' || !user || !passwordAccepted)
      throw new UnauthorizedException('Invalid credentials');
    const current = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: authCredentialsSelect,
    });
    if (
      !current ||
      parseUserStatus(current.status, current.id) !== 'active' ||
      current.sessionVersion !== user.sessionVersion ||
      current.passwordHash !== user.passwordHash ||
      current.email !== email
    )
      throw new UnauthorizedException('Invalid credentials');
    return this.toSession(current);
  }

  async me(userId: string): Promise<ContractUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: authUserContractSelect,
    });
    if (!user || parseUserStatus(user.status, user.id) !== 'active')
      throw new UnauthorizedException('User not found');
    return toContractUser(user);
  }

  // A freshly issued session must still refer to the current account and version.
  async currentSession(
    userId: string,
    version: number,
  ): Promise<AuthSessionResult> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: authCredentialsSelect,
    });
    if (
      !user ||
      parseUserStatus(user.status, user.id) !== 'active' ||
      user.sessionVersion !== version ||
      !user.emailVerifiedAt
    )
      throw new UnauthorizedException('Session revoked');
    return this.toSession(user);
  }

  getLegalDocuments(): LegalDocumentsResponse {
    return readPublishedLegalDocuments();
  }

  async getRules(): Promise<ServiceRulesResponse> {
    const rules = readPublishedTradeRules();
    return {
      rules: {
        ...rules,
        owner: this.env.SERVICE_RULES_OWNER ?? 'bidplace',
        contact: this.env.SERVICE_RULES_CONTACT ?? 'support@bidplace.test',
      },
    };
  }

  async acceptRules(auth: AuthPrincipal, input: AcceptRulesRequest) {
    const { version } = readPublishedTradeRules();
    if (input.rulesVersion !== version)
      throw new ConflictException('Rules version is stale');
    await runTradeMutation(this.prisma, async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: auth.sub },
        select: { status: true, sessionVersion: true, emailVerifiedAt: true },
      });
      if (
        !current ||
        current.status !== 'ACTIVE' ||
        current.sessionVersion !== auth.sessionVersion ||
        !current.emailVerifiedAt
      )
        throw new UnauthorizedException('Session revoked');
      const operationKey = `commerce:${version}`;
      await tx.legalAcceptance.upsert({
        where: {
          userId_operationKey_documentKind: {
            userId: auth.sub,
            operationKey,
            documentKind: 'COMMERCE_RULES',
          },
        },
        create: {
          userId: auth.sub,
          operationKey,
          documentKind: 'COMMERCE_RULES',
          action: 'ACCEPTED',
          documentVersion: version,
        },
        update: {},
      });
    });
    return authResponseSchema.parse({ user: await this.me(auth.sub) });
  }

  async logout(auth: AuthPrincipal): Promise<void> {
    await runTradeMutation(this.prisma, async (tx) => {
      await lockAuthAbuse(tx);
      const current = await tx.user.findUnique({
        where: { id: auth.sub },
        select: { sessionVersion: true },
      });
      if (!current || current.sessionVersion !== auth.sessionVersion) return;
      await this.abuse.revokeAccountChallenges(tx, auth.sub);
      await tx.user.updateMany({
        where: { id: auth.sub, sessionVersion: auth.sessionVersion },
        data: { sessionVersion: { increment: 1 } },
      });
    });
  }

  private async storedSlug(auth: AuthPrincipal): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: auth.sub },
      select: { slug: true, sessionVersion: true, status: true },
    });
    if (
      !user ||
      user.sessionVersion !== auth.sessionVersion ||
      user.status !== 'ACTIVE'
    )
      throw new UnauthorizedException('Session revoked');
    return user.slug;
  }

  private toSession(user: AuthCredentialsRecord): AuthSessionResult {
    return { user: toContractUser(user), sessionVersion: user.sessionVersion };
  }
}

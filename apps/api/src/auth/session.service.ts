import { ApiErrorCode, type AuthPrincipal } from '@bidplace/contracts';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import connectPgSimple from 'connect-pg-simple';
import type { Request, RequestHandler } from 'express';
import session from 'express-session';
import { Pool } from 'pg';

import {
  SERVER_ENV,
  type ServerEnv,
  requiresProductionSecurity,
} from '../core/config';
import { parseUserRole, parseUserStatus } from '../core/contracts';
import { PrismaService } from '../core/database';
import { AppException } from '../core/errors';
import { readCookie } from './auth.helpers';
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from './auth.constants';
import type { AuthFlowState } from './auth-flow-state';

declare module 'express-session' {
  interface SessionData {
    principal?: {
      userId: string;
      version: number;
      authenticatedAt: number;
      expiresAt: number;
    };
    authFlow?: AuthFlowState;
    commerceBidTurnstileChecked?: boolean;
  }
}

export type SessionRequest = Request & {
  auth?: AuthPrincipal;
  authReturnPath?: string;
};

@Injectable()
export class SessionService implements OnModuleDestroy {
  readonly middleware: RequestHandler;
  private readonly pool: Pool;
  private readonly leasePool: Pool;
  private readonly store: session.Store & { close?: () => void };
  private readonly logger = new Logger(SessionService.name);

  constructor(
    @Inject(SERVER_ENV) env: ServerEnv,
    private readonly prisma: PrismaService,
  ) {
    const database = new URL(env.DATABASE_URL);
    const connection = {
      connectionString: env.DATABASE_URL,
      max: 3,
      connectionTimeoutMillis: 4_000,
      idleTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    };
    this.pool = new Pool(connection);
    // Lease transactions and express-session storage must never exhaust one shared pool.
    this.leasePool = new Pool(connection);
    this.leasePool.on('error', () =>
      this.logger.error('Session lease database unavailable'),
    );
    this.pool.on('error', () =>
      this.logger.error('Session database unavailable'),
    );
    const PgStore = connectPgSimple(session);
    this.store = new PgStore({
      pool: this.pool,
      schemaName: database.searchParams.get('schema') ?? 'public',
      tableName: 'auth_sessions',
      createTableIfMissing: false,
      errorLog: () => this.logger.error('Session store unavailable'),
    });
    const handler = session({
      name: SESSION_COOKIE_NAME,
      secret: env.SESSION_SECRET,
      store: this.store,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: requiresProductionSecurity(env),
        sameSite: 'lax',
        path: '/',
        maxAge: SESSION_TTL_MS,
      },
    });
    this.middleware = (request, response, next) =>
      handler(request, response, (error?: unknown) => {
        next(
          error
            ? new ServiceUnavailableException('Session storage unavailable')
            : undefined,
        );
      });
  }

  async authenticate(
    request: SessionRequest,
    optional = false,
  ): Promise<boolean> {
    if (request.headers.authorization)
      throw new UnauthorizedException('Unsupported authentication transport');
    const principal = request.session?.principal;
    if (!principal) {
      let supplied = false;
      try {
        supplied =
          readCookie(request.headers.cookie, SESSION_COOKIE_NAME) !== null;
      } catch {
        throw new UnauthorizedException('Invalid session cookie');
      }
      if (optional && (request.session?.authFlow || !supplied)) return true;
      throw new UnauthorizedException('Authentication required');
    }
    if (
      !Number.isSafeInteger(principal.expiresAt) ||
      !Number.isSafeInteger(principal.authenticatedAt) ||
      !Number.isSafeInteger(principal.version) ||
      principal.version < 0 ||
      principal.expiresAt - principal.authenticatedAt > SESSION_TTL_MS ||
      principal.authenticatedAt > Date.now() ||
      principal.expiresAt <= Date.now()
    )
      throw new UnauthorizedException('Session expired');
    const user = await this.prisma.user.findUnique({
      where: { id: principal.userId },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        sessionVersion: true,
      },
    });
    if (
      !user ||
      user.sessionVersion !== principal.version ||
      parseUserStatus(user.status, user.id) !== 'active'
    )
      throw new UnauthorizedException('Session revoked');
    request.auth = {
      sub: user.id,
      email: user.email,
      role: parseUserRole(user.role, user.id),
      sessionVersion: user.sessionVersion,
    };
    return true;
  }

  async login(
    request: SessionRequest,
    userId: string,
    version: number,
    expectedFlowBinding?: string,
  ): Promise<void> {
    return this.withLease(request, () =>
      this.installLogin(request, userId, version, expectedFlowBinding),
    );
  }

  private async installLogin(
    request: SessionRequest,
    userId: string,
    version: number,
    expectedFlowBinding?: string,
  ): Promise<void> {
    const flow = request.session.authFlow;
    if (
      expectedFlowBinding &&
      (flow?.kind !== 'ready' ||
        flow.bindingHash !== expectedFlowBinding ||
        flow.userId !== userId ||
        flow.version !== version ||
        flow.expiresAt <= Date.now())
    ) {
      throw new UnauthorizedException('Authentication flow expired');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { status: true, sessionVersion: true, emailVerifiedAt: true },
    });
    if (
      !user ||
      parseUserStatus(user.status, userId) !== 'active' ||
      user.sessionVersion !== version
    )
      throw new UnauthorizedException('Session revoked');
    const pending =
      !request.session.principal && flow?.kind === 'ready'
        ? { id: request.sessionID, session: request.session }
        : null;
    await new Promise<void>((resolve, reject) =>
      request.session.regenerate((error: unknown) =>
        error
          ? reject(new ServiceUnavailableException('Session rotation failed'))
          : resolve(),
      ),
    );
    const now = Date.now();
    request.session.principal = {
      userId,
      version,
      authenticatedAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    try {
      await this.save(request);
    } catch (error) {
      delete request.session.principal;
      if (pending) {
        request.sessionID = pending.id;
        request.session = pending.session;
        await this.save(request);
      }
      throw error;
    }
  }

  async withLease<T>(
    request: SessionRequest,
    operation: () => Promise<T>,
  ): Promise<T> {
    const client = await this.leasePool.connect().catch(() => {
      throw new ServiceUnavailableException('Session storage unavailable');
    });
    const originalSid = request.sessionID;
    let inTransaction = false;
    let unsafe = false;
    try {
      await client.query('BEGIN');
      inTransaction = true;
      await client.query("SET LOCAL lock_timeout = '4s'");
      // Transaction-scoped lock also works through transaction-pooled PostgreSQL.
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`auth-session:${originalSid}`],
      );
      let suppliedSid: string | null;
      try {
        suppliedSid = readCookie(request.headers.cookie, SESSION_COOKIE_NAME);
      } catch {
        suppliedSid = null;
      }
      const existing = Boolean(
        request.session.principal ||
        request.session.authFlow ||
        suppliedSid?.startsWith(`s:${originalSid}.`),
      );
      if (existing) {
        // Reload via express-session so its wrapped save method tracks the latest state.
        await new Promise<void>((resolve, reject) =>
          request.session.reload((error: unknown) => {
            if (!error) resolve();
            else if (
              error instanceof Error &&
              error.message === 'failed to load session'
            )
              reject(new UnauthorizedException('Session replaced'));
            else
              reject(
                new ServiceUnavailableException('Session storage unavailable'),
              );
          }),
        );
      }
      const result = await operation();
      // Persist continuations before releasing the lease; prevent the response middleware
      // from writing an old snapshot after a newer request has acquired the same lease.
      if (
        request.session &&
        request.sessionID === originalSid &&
        (existing || request.session.principal || request.session.authFlow)
      )
        await this.save(request);
      await client.query('COMMIT');
      inTransaction = false;
      return result;
    } catch (error) {
      // Do not let express-session automatically persist a partially changed context after an error.
      Reflect.deleteProperty(request, 'session');
      if (inTransaction) {
        try {
          await client.query('ROLLBACK');
        } catch {
          unsafe = true;
        }
      }
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '55P03'
      )
        throw new AppException({
          status: 409,
          code: ApiErrorCode.CONFLICT,
          message: 'Please retry this action',
        });
      throw error;
    } finally {
      client.release(unsafe);
    }
  }

  // A long-running mail request has persisted its entire continuation under the lease.
  // Existing browsers already have this SID. Detach the response's snapshot so a late
  // response cannot reissue an older cookie after another request rotates the session.
  // New sessions still need express-session to deliver the initial cookie.
  finishLeasedMailResponse(request: SessionRequest): void {
    try {
      const cookie = readCookie(request.headers.cookie, SESSION_COOKIE_NAME);
      if (cookie?.startsWith(`s:${request.sessionID}.`)) {
        Reflect.deleteProperty(request, 'session');
      }
    } catch {
      // A malformed cookie cannot represent the already-loaded session.
    }
  }

  save(request: SessionRequest): Promise<void> {
    return new Promise((resolve, reject) =>
      request.session.save((error: unknown) =>
        error
          ? reject(new ServiceUnavailableException('Session save failed'))
          : resolve(),
      ),
    );
  }

  async destroy(request: SessionRequest): Promise<void> {
    return this.withLease(request, () => this.removeSession(request));
  }

  private async removeSession(request: SessionRequest): Promise<void> {
    return new Promise((resolve, reject) =>
      request.session.destroy((error: unknown) =>
        error
          ? reject(new ServiceUnavailableException('Session removal failed'))
          : resolve(),
      ),
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.store.close?.();
    await Promise.all([this.pool.end(), this.leasePool.end()]);
  }
}

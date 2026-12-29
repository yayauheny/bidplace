import {
  ApiErrorCode,
  userContactsRequestSchema,
  type AuthPrincipal,
  type UserContactsRequest,
  type UserContactsResponse,
  userContactsResponseSchema,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { RateLimit, RateLimitGuard } from '../antifraud';
import { PrismaService, runTradeMutation } from '../core/database';
import { AppException } from '../core/errors';
import { parseBody } from '../core/validation';
import { CurrentUser } from './current-user.decorator';
import { SessionAuthGuard } from './session-auth.guard';
import type { SessionRequest } from './session.service';
import { VerifiedEmailGuard } from './verified-email.guard';

const CONTACT_FRESHNESS_MS = 5 * 60_000;

async function readOwnContacts(
  db: Prisma.TransactionClient,
  auth: AuthPrincipal,
) {
  const user = await db.user.findUnique({
    where: { id: auth.sub },
    select: {
      status: true,
      sessionVersion: true,
      emailVerifiedAt: true,
      contactPhone: true,
      contactTelegram: true,
      contactInstagram: true,
      contactVk: true,
      author: { select: { showContactsToBuyer: true } },
    },
  });
  if (
    !user ||
    user.status !== 'ACTIVE' ||
    user.sessionVersion !== auth.sessionVersion ||
    !user.emailVerifiedAt
  )
    throw new UnauthorizedException('Session revoked');
  return {
    phone: user.contactPhone,
    telegram: user.contactTelegram,
    instagram: user.contactInstagram,
    vk: user.contactVk,
    showToBuyer: user.author?.showContactsToBuyer ?? null,
  };
}

async function assertReachableBuyer(
  tx: Prisma.TransactionClient,
  userId: string,
  previous: UserContactsResponse,
  input: UserContactsRequest,
): Promise<void> {
  const fields = ['phone', 'telegram', 'instagram', 'vk'] as const;
  if (
    !fields.some((field) => previous[field]?.trim()) ||
    fields.some((field) =>
      (input[field] === undefined ? previous[field] : input[field])?.trim(),
    )
  )
    return;

  // A prior valid bid can become the winner after another bidder is banned.
  const outstanding = await tx.user.findFirst({
    where: {
      id: userId,
      OR: [
        { buyerOrders: { some: { status: 'ACTIVE' } } },
        {
          bids: {
            some: {
              voidedAt: null,
              listing: { status: { in: ['SCHEDULED', 'LIVE'] } },
            },
          },
        },
      ],
    },
    select: { id: true },
  });
  if (outstanding)
    throw new AppException({
      status: 409,
      code: ApiErrorCode.BUYER_CONTACTS_REQUIRED,
      message: 'Keep at least one contact while a bid or order is outstanding',
    });
}

function assertFreshSession(
  request: SessionRequest,
  auth: AuthPrincipal,
): void {
  const principal = request.session.principal;
  if (
    !principal ||
    principal.userId !== auth.sub ||
    principal.version !== auth.sessionVersion ||
    !Number.isSafeInteger(principal.authenticatedAt) ||
    principal.authenticatedAt > Date.now() ||
    Date.now() - principal.authenticatedAt > CONTACT_FRESHNESS_MS ||
    principal.expiresAt <= Date.now()
  ) {
    throw new UnauthorizedException(
      'Для смены контактов войдите в аккаунт заново',
    );
  }
}

function storedTelegram(value: string): string {
  const link = /^https:\/\/t\.me\/([A-Za-z0-9_]{5,32})$/.exec(value);
  return link?.[1] ? `@${link[1]}` : value;
}

@Controller('me')
@UseGuards(SessionAuthGuard, VerifiedEmailGuard)
export class ContactsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('contacts')
  @Header('Cache-Control', 'private, no-store')
  async read(@CurrentUser() auth: AuthPrincipal) {
    return userContactsResponseSchema.parse(
      await readOwnContacts(this.prisma, auth),
    );
  }

  @Put('contacts')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    keyPrefix: 'auth:contacts',
    limit: 10,
    windowMs: 60 * 60_000,
    scope: 'user',
  })
  @Header('Cache-Control', 'private, no-store')
  async update(
    @CurrentUser() auth: AuthPrincipal,
    @Body() body: unknown,
    @Req() request: SessionRequest,
  ) {
    assertFreshSession(request, auth);
    const input = parseBody(userContactsRequestSchema, body);
    if (Object.keys(input).length === 0)
      throw new BadRequestException('Contact change is empty');
    const stored = await runTradeMutation(this.prisma, async (tx) => {
      assertFreshSession(request, auth);
      // Re-check the account even if only the author visibility flag is changed.
      const previous = await readOwnContacts(tx, auth);
      await assertReachableBuyer(tx, auth.sub, previous, input);
      if (input.showToBuyer !== undefined && previous.showToBuyer === null)
        throw new BadRequestException('Seller profile is required');
      const data: Prisma.UserUpdateInput = {};
      if (input.phone !== undefined) data.contactPhone = input.phone;
      if (input.telegram !== undefined)
        data.contactTelegram =
          input.telegram === null ? null : storedTelegram(input.telegram);
      if (input.instagram !== undefined)
        data.contactInstagram = input.instagram;
      if (input.vk !== undefined) data.contactVk = input.vk;
      if (Object.keys(data).length > 0)
        await tx.user.update({ where: { id: auth.sub }, data });
      if (input.showToBuyer !== undefined)
        await tx.author.update({
          where: { userId: auth.sub },
          data: { showContactsToBuyer: input.showToBuyer },
        });
      await tx.auditEvent.create({
        data: {
          actorUserId: auth.sub,
          targetType: 'USER',
          targetId: auth.sub,
          action: 'CONTACTS_CHANGED',
        },
      });
      return readOwnContacts(tx, auth);
    });
    return userContactsResponseSchema.parse(stored);
  }
}

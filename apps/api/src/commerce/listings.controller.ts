import {
  adminRemoveListingRequestSchema,
  adminRemovedListingSchema,
  authorCancelledListingSchema,
  createdListingSchema,
  createListingRequestSchema,
  placeBidRequestSchema,
  purchaseRequestSchema,
  type AuthPrincipal,
} from '@bidplace/contracts';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AdminGuard } from '../admin/admin.guard';
import { RateLimit, RateLimitGuard } from '../antifraud';
import {
  CurrentUser,
  OptionalSessionAuthGuard,
  SessionAuthGuard,
  VerifiedEmailGuard,
} from '../auth';
import { parseBody } from '../core/validation';
import { BidsService } from './bids.service';
import { CommerceGuards } from './commerce-guards';
import { ListingsService } from './listings.service';
import { OrdersService } from './orders.service';

const uuid = new ParseUUIDPipe({ version: '4' });
@Controller()
export class ListingsController {
  constructor(
    private readonly listings: ListingsService,
    private readonly bids: BidsService,
    private readonly orders: OrdersService,
    private readonly guards: CommerceGuards,
  ) {}

  @Header('Cache-Control', 'private, no-store')
  @Get('commerce/availability')
  availability() {
    return this.guards.availability();
  }

  @Header('Cache-Control', 'private, no-store')
  @Post('works/:id/listings')
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard)
  async create(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return createdListingSchema.parse(
      await this.listings.create(
        auth,
        id,
        parseBody(createListingRequestSchema, body),
      ),
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Post('listings/:id/cancel')
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard)
  async cancel(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
  ) {
    return authorCancelledListingSchema.parse(
      await this.listings.cancelByAuthor(auth, id),
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Post('admin/listings/:id/remove')
  @UseGuards(SessionAuthGuard, AdminGuard)
  async remove(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return adminRemovedListingSchema.parse(
      await this.listings.removeByAdmin(
        auth,
        id,
        parseBody(adminRemoveListingRequestSchema, body),
      ),
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Post('listings/:id/bids')
  @HttpCode(200)
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard, RateLimitGuard)
  @RateLimit({
    keyPrefix: 'commerce:bid-request',
    limit: 60,
    windowMs: 60_000,
    scope: 'user',
  })
  placeBid(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return this.bids.placeBid(auth, id, parseBody(placeBidRequestSchema, body));
  }
  @Header('Cache-Control', 'private, no-store')
  @Post('listings/:id/purchase')
  @HttpCode(200)
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard, RateLimitGuard)
  @RateLimit({
    keyPrefix: 'commerce:purchase-request',
    limit: 60,
    windowMs: 60_000,
    scope: 'user',
  })
  purchase(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return this.orders.purchase(
      auth,
      id,
      parseBody(purchaseRequestSchema, body),
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('listings/:id/bids')
  history(@Param('id', uuid) id: string) {
    return this.bids.list(id);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('works/:publicId/lot')
  @UseGuards(OptionalSessionAuthGuard)
  async lot(
    @Param('publicId') publicId: string,
    @CurrentUser() auth: AuthPrincipal | undefined,
    @Res() response: Response,
  ): Promise<void> {
    response.status(200).json(await this.listings.getPublicLot(publicId, auth));
  }
}

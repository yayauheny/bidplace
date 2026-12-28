import type { AuthPrincipal } from '@bidplace/contracts';
import {
  adminQueueQuerySchema,
  adminHistoryQuerySchema,
  adminProductStatusUpdateRequestSchema,
  adminSellerStatusUpdateRequestSchema,
  adminUserRevokeSessionsRequestSchema,
  adminUserTradeBlockRequestSchema,
  adminUserCardSchema,
  adminUserStatusResponseSchema,
  adminUserStatusUpdateRequestSchema,
  adminUsersLookupQuerySchema,
  adminUsersLookupResponseSchema,
  adminModerationSummariesSchema,
  adminSellerDetailSchema,
  adminProductDetailSchema,
  adminHistoryResponseSchema,
  adminSellerStatusResponseSchema,
  adminProductStatusResponseSchema,
} from '@bidplace/contracts';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SessionAuthGuard, CurrentUser } from '../auth';
import { parseBody, parseQuery } from '../core/validation';
import { AdminGuard } from './admin.guard';
import { AdminModerationService } from './admin-moderation.service';
import { AdminUserService } from './admin-user.service';

const PRIVATE = 'private, no-store';
const uuid = new ParseUUIDPipe({ version: '4' });
@Controller('admin')
@UseGuards(SessionAuthGuard, AdminGuard)
export class AdminController {
  constructor(
    private readonly moderation: AdminModerationService,
    private readonly users: AdminUserService,
  ) {}

  @Get('seller-profiles/summary')
  @Header('Cache-Control', PRIVATE)
  async sellerSummaries(
    @CurrentUser() auth: AuthPrincipal,
    @Query() query: unknown,
  ) {
    return adminModerationSummariesSchema.parse(
      await this.moderation.summaries(
        auth,
        'AUTHOR',
        parseQuery(adminQueueQuerySchema, query),
      ),
    );
  }
  @Get('products/summary')
  @Header('Cache-Control', PRIVATE)
  async productSummaries(
    @CurrentUser() auth: AuthPrincipal,
    @Query() query: unknown,
  ) {
    return adminModerationSummariesSchema.parse(
      await this.moderation.summaries(
        auth,
        'WORK',
        parseQuery(adminQueueQuerySchema, query),
      ),
    );
  }
  @Get('seller-profiles/:id')
  @Header('Cache-Control', PRIVATE)
  async sellerDetail(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
  ) {
    return adminSellerDetailSchema.parse(
      await this.moderation.sellerDetail(auth, id),
    );
  }
  @Get('products/:id')
  @Header('Cache-Control', PRIVATE)
  async productDetail(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
  ) {
    return adminProductDetailSchema.parse(
      await this.moderation.productDetail(auth, id),
    );
  }
  @Get('seller-profiles/:id/history')
  @Header('Cache-Control', PRIVATE)
  async sellerHistory(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Query() query: unknown,
  ) {
    return adminHistoryResponseSchema.parse(
      await this.moderation.history(
        auth,
        'AUTHOR',
        id,
        parseQuery(adminHistoryQuerySchema, query),
      ),
    );
  }
  @Get('products/:id/history')
  @Header('Cache-Control', PRIVATE)
  async productHistory(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Query() query: unknown,
  ) {
    return adminHistoryResponseSchema.parse(
      await this.moderation.history(
        auth,
        'WORK',
        id,
        parseQuery(adminHistoryQuerySchema, query),
      ),
    );
  }
  @Patch('seller-profiles/:id/status')
  @Header('Cache-Control', PRIVATE)
  async updateSeller(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return adminSellerStatusResponseSchema.parse(
      await this.moderation.updateSellerStatus(
        auth,
        id,
        parseBody(adminSellerStatusUpdateRequestSchema, body),
      ),
    );
  }
  @Patch('products/:id/status')
  @Header('Cache-Control', PRIVATE)
  async updateProduct(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return adminProductStatusResponseSchema.parse(
      await this.moderation.updateProductStatus(
        auth,
        id,
        parseBody(adminProductStatusUpdateRequestSchema, body),
      ),
    );
  }
  @Get('users')
  @Header('Cache-Control', PRIVATE)
  async lookupUsers(
    @CurrentUser() auth: AuthPrincipal,
    @Query() query: unknown,
  ) {
    return adminUsersLookupResponseSchema.parse(
      await this.users.lookupByEmail(
        auth,
        parseQuery(adminUsersLookupQuerySchema, query).email,
      ),
    );
  }
  @Get('users/:id')
  @Header('Cache-Control', PRIVATE)
  async userCard(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
  ) {
    return adminUserCardSchema.parse(await this.users.card(auth, id));
  }
  @Patch('users/:id/status')
  @Header('Cache-Control', PRIVATE)
  async updateUserStatus(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return adminUserStatusResponseSchema.parse(
      await this.users.updateStatus(
        auth,
        id,
        parseBody(adminUserStatusUpdateRequestSchema, body),
      ),
    );
  }
  @Patch('users/:id/trade-block')
  @Header('Cache-Control', PRIVATE)
  async updateTradeBlock(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return adminUserStatusResponseSchema.parse(
      await this.users.updateTradeBlock(
        auth,
        id,
        parseBody(adminUserTradeBlockRequestSchema, body),
      ),
    );
  }
  @Post('users/:id/revoke-sessions')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', PRIVATE)
  async revokeUserSessions(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return adminUserStatusResponseSchema.parse(
      await this.users.revokeSessions(
        auth,
        id,
        parseBody(adminUserRevokeSessionsRequestSchema, body),
      ),
    );
  }
}

import {
  adminOrderOutcomeRequestSchema,
  adminReviewOrdersQuerySchema,
  adminReviewOrdersResponseSchema,
  failOrderRequestSchema,
  orderDetailSchema,
  orderNoteRequestSchema,
  orderReceiptDataSchema,
  ordersListQuerySchema,
  ordersListResponseSchema,
  type AuthPrincipal,
} from '@bidplace/contracts';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../admin/admin.guard';
import { CurrentUser, SessionAuthGuard, VerifiedEmailGuard } from '../auth';
import { parseBody, parseQuery } from '../core/validation';
import { orderNotFound, validOrderPublicId } from './order-view';
import { OrdersService } from './orders.service';

@Controller()
@UseGuards(SessionAuthGuard, VerifiedEmailGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get('me/orders')
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentUser() auth: AuthPrincipal, @Query() query: unknown) {
    return ordersListResponseSchema.parse(
      await this.orders.list(auth, parseQuery(ordersListQuerySchema, query)),
    );
  }
  @Get('orders/:publicId')
  @Header('Cache-Control', 'private, no-store')
  async get(
    @CurrentUser() auth: AuthPrincipal,
    @Param('publicId') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    if (Object.hasOwn(query, 'dealCode')) return orderNotFound();
    return orderDetailSchema.parse(
      await this.orders.get(auth, validOrderPublicId(id)),
    );
  }
  @Get('orders/:publicId/receipt-data')
  @Header('Cache-Control', 'private, no-store')
  async receiptData(
    @CurrentUser() auth: AuthPrincipal,
    @Param('publicId') id: string,
  ) {
    return orderReceiptDataSchema.parse(
      await this.orders.receiptData(auth, validOrderPublicId(id)),
    );
  }
  @Post('orders/:publicId/complete')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async complete(
    @CurrentUser() auth: AuthPrincipal,
    @Param('publicId') id: string,
  ) {
    return orderDetailSchema.parse(
      await this.orders.complete(auth, validOrderPublicId(id)),
    );
  }
  @Post('orders/:publicId/fail')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async fail(
    @CurrentUser() auth: AuthPrincipal,
    @Param('publicId') id: string,
    @Body() body: unknown,
  ) {
    return orderDetailSchema.parse(
      await this.orders.fail(
        auth,
        validOrderPublicId(id),
        parseBody(failOrderRequestSchema, body),
      ),
    );
  }
  @Put('orders/:publicId/note')
  @Header('Cache-Control', 'private, no-store')
  async note(
    @CurrentUser() auth: AuthPrincipal,
    @Param('publicId') id: string,
    @Body() body: unknown,
  ) {
    return orderDetailSchema.parse(
      await this.orders.note(
        auth,
        validOrderPublicId(id),
        parseBody(orderNoteRequestSchema, body).note,
      ),
    );
  }
  @Get('admin/orders/review')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'private, no-store')
  async reviewQueue(
    @CurrentUser() auth: AuthPrincipal,
    @Query() query: unknown,
  ) {
    return adminReviewOrdersResponseSchema.parse(
      await this.orders.listReviews(
        auth,
        parseQuery(adminReviewOrdersQuerySchema, query),
      ),
    );
  }
  @Post('admin/orders/:publicId/outcome')
  @UseGuards(AdminGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async outcome(
    @CurrentUser() auth: AuthPrincipal,
    @Param('publicId') id: string,
    @Body() body: unknown,
  ) {
    return orderDetailSchema.parse(
      await this.orders.adminOutcome(
        auth,
        validOrderPublicId(id),
        parseBody(adminOrderOutcomeRequestSchema, body),
      ),
    );
  }
}

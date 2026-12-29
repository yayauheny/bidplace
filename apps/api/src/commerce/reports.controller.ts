import {
  adminReportsQuerySchema,
  adminReportsResponseSchema,
  createReportRequestSchema,
  reportSchema,
  resolveReportRequestSchema,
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
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../admin/admin.guard';
import { RateLimit, RateLimitGuard } from '../antifraud';
import { CurrentUser, SessionAuthGuard, VerifiedEmailGuard } from '../auth';
import { parseBody, parseQuery } from '../core/validation';
import { validOrderPublicId } from './order-view';
import { ReportsService } from './reports.service';

@Controller()
@UseGuards(SessionAuthGuard, VerifiedEmailGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}
  @Post('orders/:publicId/reports')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    keyPrefix: 'commerce:report-request',
    limit: 60,
    windowMs: 60_000,
    scope: 'user',
  })
  @Header('Cache-Control', 'private, no-store')
  async create(
    @CurrentUser() auth: AuthPrincipal,
    @Param('publicId') id: string,
    @Body() body: unknown,
  ) {
    return reportSchema.parse(
      await this.reports.create(
        auth,
        validOrderPublicId(id),
        parseBody(createReportRequestSchema, body),
      ),
    );
  }
  @Get('admin/reports')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentUser() auth: AuthPrincipal, @Query() query: unknown) {
    return adminReportsResponseSchema.parse(
      await this.reports.list(auth, parseQuery(adminReportsQuerySchema, query)),
    );
  }
  @Post('admin/reports/:id/resolve')
  @UseGuards(AdminGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async resolve(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return reportSchema.parse(
      await this.reports.resolve(
        auth,
        id,
        parseBody(resolveReportRequestSchema, body),
      ),
    );
  }
}

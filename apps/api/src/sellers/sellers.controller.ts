import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  sellerProfileCreateRequestSchema,
  sellerProfileUpdateRequestSchema,
  versionRequestSchema,
  sellerProductsQuerySchema,
  type AuthPrincipal,
} from '@bidplace/contracts';
import { SessionAuthGuard, CurrentUser, VerifiedEmailGuard } from '../auth';
import { parseBody, parseQuery } from '../core/validation';
import { ProductsService } from '../products/products.service';
import { mutationActor } from '../products/product-write-guard';
import { SellersService } from './sellers.service';

@Controller()
@UseGuards(SessionAuthGuard)
export class SellersController {
  constructor(
    private readonly sellers: SellersService,
    private readonly products: ProductsService,
  ) {}
  @Get(['seller/profile', 'author/application'])
  @Header('Cache-Control', 'private, no-store')
  getMine(@CurrentUser() auth: AuthPrincipal) {
    return this.sellers.getMine(auth.sub);
  }

  @Post('seller/profile')
  @UseGuards(VerifiedEmailGuard)
  create(@CurrentUser() auth: AuthPrincipal, @Body() body: unknown) {
    return this.sellers.create(
      mutationActor(auth),
      parseBody(sellerProfileCreateRequestSchema, body),
    );
  }

  @Patch('seller/profile')
  @UseGuards(VerifiedEmailGuard)
  update(@CurrentUser() auth: AuthPrincipal, @Body() body: unknown) {
    return this.sellers.update(
      mutationActor(auth),
      parseBody(sellerProfileUpdateRequestSchema, body),
    );
  }

  @Post('author/application/submit')
  @UseGuards(VerifiedEmailGuard)
  submit(@CurrentUser() auth: AuthPrincipal, @Body() body: unknown) {
    return this.sellers.submit(
      mutationActor(auth),
      parseBody(versionRequestSchema, body).expectedVersion,
    );
  }

  @Post('seller/profile/withdraw')
  @UseGuards(VerifiedEmailGuard)
  withdraw(@CurrentUser() auth: AuthPrincipal, @Body() body: unknown) {
    return this.sellers.withdraw(
      mutationActor(auth),
      parseBody(versionRequestSchema, body).expectedVersion,
    );
  }

  @Get('seller/products')
  @Header('Cache-Control', 'private, no-store')
  listProducts(@CurrentUser() auth: AuthPrincipal, @Query() query: unknown) {
    const { page, limit } = parseQuery(sellerProductsQuerySchema, query);
    return this.products.listProducts(auth.sub, page, limit);
  }
  @Get('seller/products/:id')
  @Header('Cache-Control', 'private, no-store')
  getProduct(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.products.getProduct(auth.sub, id);
  }
}

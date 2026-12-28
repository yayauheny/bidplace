import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  productWriteRequestSchema,
  productUpdateRequestSchema,
  storyWriteRequestSchema,
  versionRequestSchema,
  type AuthPrincipal,
} from '@bidplace/contracts';
import { SessionAuthGuard, CurrentUser, VerifiedEmailGuard } from '../auth';
import { parseBody } from '../core/validation';
import { mutationActor } from './product-write-guard';
import { ProductsService } from './products.service';

@Controller('products')
@UseGuards(SessionAuthGuard, VerifiedEmailGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}
  @Post()
  create(@CurrentUser() auth: AuthPrincipal, @Body() body: unknown) {
    return this.products.create(
      mutationActor(auth),
      parseBody(productWriteRequestSchema, body),
    );
  }
  @Patch(':id')
  update(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.products.update(
      mutationActor(auth),
      id,
      parseBody(productUpdateRequestSchema, body),
    );
  }
  @Put(':id/creation')
  replaceCreation(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.products.replaceCreationStory(
      mutationActor(auth),
      id,
      parseBody(storyWriteRequestSchema, body),
    );
  }
  @Post(':id/submit')
  submit(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.products.submit(
      mutationActor(auth),
      id,
      parseBody(versionRequestSchema, body).expectedVersion,
    );
  }
  @Post(':id/withdraw')
  withdraw(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.products.withdraw(
      mutationActor(auth),
      id,
      parseBody(versionRequestSchema, body).expectedVersion,
    );
  }
  @Post(':id/hide')
  hide(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.products.hide(
      mutationActor(auth),
      id,
      parseBody(versionRequestSchema, body).expectedVersion,
    );
  }
  @Post(':id/unhide')
  unhide(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.products.unhide(
      mutationActor(auth),
      id,
      parseBody(versionRequestSchema, body).expectedVersion,
    );
  }
  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() auth: AuthPrincipal,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.products.remove(
      mutationActor(auth),
      id,
      parseBody(versionRequestSchema, body).expectedVersion,
    );
  }
}

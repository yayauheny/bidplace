import { Controller, Get, Query } from '@nestjs/common';
import { CatalogService } from './catalog.service';

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}
  @Get('countries')
  listCountries(@Query('q') query?: string) {
    return this.catalog.listCountries(
      typeof query === 'string' ? query : undefined,
    );
  }
}

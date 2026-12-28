import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  portfolioWorksQuerySchema,
  portfolioAuthorsQuerySchema,
  portfolioCabinetWorksQuerySchema,
  type AuthPrincipal,
} from '@bidplace/contracts';
import { SessionAuthGuard, CurrentUser } from '../auth';
import { parseQuery } from '../core/validation';
import { PortfolioService } from './portfolio.service';
@Controller()
export class PortfolioController {
  constructor(private readonly portfolio: PortfolioService) {}
  @Get('portfolio/home')
  @Header('Cache-Control', 'no-store')
  home() {
    return this.portfolio.home();
  }
  @Get('portfolio/facets')
  @Header('Cache-Control', 'no-store')
  facets() {
    return this.portfolio.facets();
  }
  @Get('works')
  @Header('Cache-Control', 'no-store')
  listWorks(@Query() query: unknown) {
    return this.portfolio.listWorks(
      parseQuery(portfolioWorksQuerySchema, query),
    );
  }
  @Get('works/:publicId')
  @Header('Cache-Control', 'no-store')
  getWork(@Param('publicId') publicId: string) {
    return this.portfolio.getWork(publicId);
  }
  @Get('authors')
  @Header('Cache-Control', 'no-store')
  listAuthors(@Query() query: unknown) {
    return this.portfolio.listAuthors(
      parseQuery(portfolioAuthorsQuerySchema, query),
    );
  }
  @Get('authors/:slug')
  @Header('Cache-Control', 'no-store')
  getAuthor(@Param('slug') slug: string, @Query() query: unknown) {
    return this.portfolio.getAuthor(
      slug,
      parseQuery(portfolioWorksQuerySchema, query),
    );
  }
  @Get('author/cabinet/works')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionAuthGuard)
  cabinetWorks(@CurrentUser() auth: AuthPrincipal, @Query() query: unknown) {
    return this.portfolio.cabinetWorks(
      auth.sub,
      parseQuery(portfolioCabinetWorksQuerySchema, query),
    );
  }
}

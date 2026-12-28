import { Injectable } from '@nestjs/common';
import { listCountries } from '@bidplace/contracts';

@Injectable()
export class CatalogService {
  listCountries(query?: string) {
    return { countries: listCountries(query?.slice(0, 120)) };
  }
}

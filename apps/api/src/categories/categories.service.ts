import { Injectable } from '@nestjs/common';
import { PrismaService } from '../core/database';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}
  async listCategories() {
    const categories = await this.prisma.category.findMany({
      where: { active: true },
      orderBy: [{ name: 'asc' }, { slug: 'asc' }],
      select: { id: true, slug: true, name: true, active: true },
    });
    return { categories };
  }
}

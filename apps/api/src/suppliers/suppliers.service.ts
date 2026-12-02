import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { SearchQuery } from './search-query';

@Injectable()
export class SuppliersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async categories() { return { items: await this.prisma.category.findMany({ select: { id: true, slug: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }) }; }
  async regions() { return { items: await this.prisma.region.findMany({ select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }) }; }
  async search({ category, regionId, page, limit }: SearchQuery) {
    const where: Prisma.SupplierWhereInput = {
      isActive: true,
      ...(category ? { offers: { some: { category: { slug: category } } } } : {}),
      ...(regionId ? { regions: { some: { regionId } } } : {}),
    };
    const [total, suppliers] = await this.prisma.$transaction([
      this.prisma.supplier.count({ where }),
      this.prisma.supplier.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, type: true, city: true, region: true, minOrderValue: true, minOrderUnit: true, deliveryTerms: true, sourceName: true, sourceUrl: true, sourceCollectedAt: true,
          regions: { select: { region: { select: { id: true, name: true } } }, orderBy: { region: { name: 'asc' } } },
          offers: { where: category ? { category: { slug: category } } : {}, orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true, name: true, priceFrom: true, priceUnit: true, category: { select: { slug: true, name: true } } } },
        } }),
    ]);
    return { items: suppliers.map(s => ({ id: s.id, name: s.name, type: s.type, city: s.city, region: s.region,
      matchingOffers: s.offers.map(o => ({ ...o, priceFrom: o.priceFrom?.toFixed(2) ?? null })),
      deliveryRegions: s.regions.map(r => r.region), minOrderValue: s.minOrderValue?.toFixed(2) ?? null,
      minOrderUnit: s.minOrderUnit, deliveryTerms: s.deliveryTerms,
      source: { name: s.sourceName, url: s.sourceUrl, collectedAt: s.sourceCollectedAt.toISOString() } })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }
}

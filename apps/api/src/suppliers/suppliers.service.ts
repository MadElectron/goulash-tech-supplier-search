import {
  Inject,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { SearchQuery } from './search-query';
import { columns, validateCsv } from '../import/csv-validate';

/** Строит общие условия поиска и выгрузки до применения пагинации. */
function supplierFilter(query: SearchQuery): Prisma.SupplierWhereInput {
  const { category, regionId, hasContacts, hasPrice, hasDelivery, hasDocuments } = query;
  const demo: Prisma.SupplierWhereInput = {
    OR: [
      { sourceName: 'Демонстрационный набор MVP' },
      {
        sourceName: { in: ['Демонстрационный источник', 'Тест проверки CSV'] },
        sourceUrl: 'https://example.com/supplier',
      },
    ],
  };
  const conditions: Prisma.SupplierWhereInput[] = [];
  if (category || hasPrice)
    conditions.push({
      offers: {
        some: {
          ...(category ? { category: { slug: category } } : {}),
          ...(hasPrice ? { priceFrom: { not: null } } : {}),
        },
      },
    });
  if (regionId) conditions.push({ regions: { some: { regionId } } });
  if (hasContacts)
    conditions.push({
      OR: [
        { NOT: demo, contacts: { some: { type: { in: ['PHONE', 'EMAIL'] }, value: { not: '' } } } },
        {
          AND: [
            demo,
            {
              contacts: {
                some: {
                  OR: [
                    { type: 'PHONE', value: { notIn: ['', '+79991234567'] } },
                    { type: 'EMAIL', value: { notIn: ['', 'sales@supplier.com'] } },
                  ],
                },
              },
            },
          ],
        },
      ],
    });
  if (hasDelivery)
    conditions.push({ OR: [{ deliveryTerms: { not: '' } }, { regions: { some: {} } }] });
  if (hasDocuments) conditions.push({ certificates: { some: {} } });
  return { isActive: true, hiddenAt: null, AND: conditions };
}
/** Экранирует CSV-значение и защищает таблицы от выполнения формул. */
function csvCell(value: string) {
  const safe = /^(?:[\t\r\n]| *[=+@\-])/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

@Injectable()
export class SuppliersService {
  /** Подключает базу для поиска и выгрузки поставщиков. */
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  /** Возвращает отсортированный справочник категорий. */
  async categories() {
    return {
      items: await this.prisma.category.findMany({
        select: { id: true, slug: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    };
  }
  /** Возвращает отсортированный справочник регионов. */
  async regions() {
    return {
      items: await this.prisma.region.findMany({
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    };
  }
  /** Ищет поставщиков и возвращает подходящие предложения, источники и сведения пагинации. */
  async search(query: SearchQuery) {
    const { category, page, limit } = query;
    const where = supplierFilter(query);
    const [total, suppliers] = await this.prisma.$transaction([
      this.prisma.supplier.count({ where }),
      this.prisma.supplier.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          type: true,
          city: true,
          region: true,
          website: true,
          verificationStatus: true,
          minOrderValue: true,
          minOrderUnit: true,
          deliveryTerms: true,
          sourceName: true,
          sourceUrl: true,
          sourceCollectedAt: true,
          categories: {
            select: { category: { select: { slug: true, name: true } } },
            orderBy: { category: { name: 'asc' } },
          },
          contacts: {
            select: { type: true, value: true, label: true, isPrimary: true },
            orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
          },
          sources: {
            orderBy: [{ collectedAt: 'desc' }, { id: 'asc' }],
            select: {
              id: true,
              sourceName: true,
              sourceUrl: true,
              externalId: true,
              sourceUpdatedAt: true,
              collectedAt: true,
              status: true,
              observations: {
                orderBy: [{ observedAt: 'desc' }, { id: 'asc' }],
                select: {
                  id: true,
                  offerId: true,
                  field: true,
                  availability: true,
                  observedAt: true,
                  note: true,
                  observedValue: true,
                },
              },
            },
          },
          _count: { select: { certificates: true } },
          regions: {
            select: { region: { select: { id: true, name: true } } },
            orderBy: { region: { name: 'asc' } },
          },
          offers: {
            where: category ? { category: { slug: category } } : {},
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              name: true,
              priceFrom: true,
              priceUnit: true,
              category: { select: { slug: true, name: true } },
            },
          },
        },
      }),
    ]);
    return {
      items: suppliers.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        city: s.city,
        region: s.region,
        matchingOffers: s.offers.map((o) => ({ ...o, priceFrom: o.priceFrom?.toFixed(2) ?? null })),
        deliveryRegions: s.regions.map((r) => r.region),
        supplierCategories: s.categories.map((c) => c.category),
        certificates: { status: s.verificationStatus, count: s._count.certificates },
        website: s.website,
        contacts: s.contacts.filter(
          (c) =>
            !(
              s.sourceName === 'Демонстрационный набор MVP' &&
              s.sourceUrl === 'https://example.com/demo-data' &&
              c.type === 'WEBSITE' &&
              c.value === 'https://example.com'
            ),
        ),
        sources: s.sources.map((source) => ({
          id: source.id,
          name: source.sourceName,
          url: source.sourceUrl,
          externalId: source.externalId,
          sourceUpdatedAt: source.sourceUpdatedAt?.toISOString() ?? null,
          collectedAt: source.collectedAt.toISOString(),
          status: source.status,
          observations: source.observations.map((observation) => ({
            ...observation,
            observedAt: observation.observedAt.toISOString(),
          })),
        })),
        minOrderValue: s.minOrderValue?.toFixed(2) ?? null,
        minOrderUnit: s.minOrderUnit,
        deliveryTerms: s.deliveryTerms,
        source: {
          name: s.sourceName,
          url: s.sourceUrl,
          collectedAt: s.sourceCollectedAt.toISOString(),
        },
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /** Формирует CSV всех найденных предложений в формате импорта. */
  async exportCsv(query: SearchQuery) {
    const { category } = query;
    const maxRows = 5000;
    const suppliers = await this.prisma.supplier.findMany({
      where: supplierFilter(query),
      take: maxRows + 1,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        inn: true,
        city: true,
        region: true,
        website: true,
        sourceName: true,
        sourceUrl: true,
        deliveryTerms: true,
        minOrderValue: true,
        minOrderUnit: true,
        regions: {
          select: { region: { select: { name: true } } },
          orderBy: { region: { name: 'asc' } },
        },
        contacts: {
          select: { type: true, value: true },
          orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
        },
        offers: {
          where: category ? { category: { slug: category } } : { categoryId: { not: null } },
          select: {
            id: true,
            name: true,
            priceFrom: true,
            priceUnit: true,
            category: { select: { slug: true } },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (suppliers.length > maxRows)
      throw new PayloadTooLargeException(
        'Слишком много поставщиков для одной выгрузки; уточните фильтры',
      );
    const lines = [columns.map(csvCell).join(',')];
    for (const s of suppliers)
      for (const offer of s.offers) {
        if (!offer.category) continue;
        if (lines.length > maxRows)
          throw new PayloadTooLargeException(
            'Слишком много предложений для одной выгрузки; уточните фильтры',
          );
        const demo =
          s.sourceName === 'Демонстрационный набор MVP' &&
          s.sourceUrl === 'https://example.com/demo-data';
        const values = [
          `export-${offer.id}`,
          s.name,
          s.inn || '',
          offer.name,
          offer.category.slug,
          s.city || '',
          s.region || '',
          s.regions.map((r) => r.region.name).join('|'),
          s.website || '',
          s.contacts.find((c) => c.type === 'PHONE')?.value || '',
          s.contacts.find((c) => c.type === 'EMAIL')?.value || '',
          s.sourceName,
          s.sourceUrl,
          s.deliveryTerms || '',
          offer.priceFrom?.toFixed(2) || '',
          offer.priceUnit || '',
          s.minOrderValue?.toFixed(2) || '',
          s.minOrderUnit || '',
        ];
        if (demo && values[8] === 'https://example.com') values[8] = '';
        lines.push(values.map(csvCell).join(','));
      }
    if (lines.length === 1)
      throw new UnprocessableEntityException('Нет предложений с категорией для выгрузки');
    const output = `\uFEFF${lines.join('\r\n')}\r\n`;
    if (Buffer.byteLength(output, 'utf8') > 5 * 1024 * 1024)
      throw new PayloadTooLargeException('Выгрузка превышает 5 МиБ; уточните фильтры');
    const validation = validateCsv(output);
    if (validation.invalid)
      throw new UnprocessableEntityException(
        `Невозможно выгрузить данные в формате импорта: строк с ошибками — ${validation.invalid}`,
      );
    return output;
  }
}

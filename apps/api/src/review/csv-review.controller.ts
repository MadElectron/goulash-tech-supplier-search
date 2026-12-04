import { UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { csvHash } from '../import/csv-import';
import { columns, type SupplierCsvRow } from '../import/csv-validate';
import { parseReviewPage, reviewNextCursor, reviewWhere } from './review-pagination';

type Db = Prisma.TransactionClient;
const allowed = [
  'website',
  'phone',
  'email',
  'delivery_terms',
  'delivery_regions',
  'min_order_value',
  'product',
  'product_price',
] as const;
type Field = (typeof allowed)[number];
const include = {
  contacts: { orderBy: { id: 'asc' as const } },
  regions: { include: { region: true }, orderBy: { regionId: 'asc' as const } },
  offers: { include: { category: true }, orderBy: { id: 'asc' as const } },
  sources: { orderBy: { id: 'asc' as const } },
};
/** Собирает текущие данные поставщика и версию снимка для проверки конфликта. */
async function supplierSnapshot(db: Db, id: string) {
  const supplier = await db.supplier.findUnique({ where: { id }, include });
  if (!supplier) return null;
  const current = {
    id: supplier.id,
    name: supplier.name,
    inn: supplier.inn,
    website: supplier.website,
    delivery_terms: supplier.deliveryTerms,
    min_order_value: supplier.minOrderValue?.toString() ?? null,
    min_order_unit: supplier.minOrderUnit,
    phone: supplier.contacts.filter((c) => c.type === 'PHONE').map((c) => c.value),
    email: supplier.contacts.filter((c) => c.type === 'EMAIL').map((c) => c.value),
    delivery_regions: supplier.regions.map((r) => r.region.name),
    product: supplier.offers.map((o) => ({
      id: o.id,
      name: o.name,
      category: o.category?.name ?? null,
      price: o.priceFrom?.toString() ?? null,
      unit: o.priceUnit,
    })),
    sources: supplier.sources.map((s) => ({
      name: s.sourceName,
      url: s.sourceUrl,
      collectedAt: s.collectedAt.toISOString(),
    })),
  };
  return { current, version: createHash('sha256').update(JSON.stringify(current)).digest('hex') };
}
/** Проверяет структуру сохранённой строки CSV перед принятием решения. */
function validRow(raw: Prisma.JsonValue): SupplierCsvRow {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    columns.some((key) => typeof (raw as Record<string, unknown>)[key] !== 'string')
  )
    throw new ConflictException('Исходная строка повреждена');
  return raw as SupplierCsvRow;
}

@UseGuards(AuthGuard)
@Controller('csv-reviews')
export class CsvReviewController {
  /** Подключает базу для проверки CSV-конфликтов. */
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  /** Возвращает порцию CSV-конфликтов со снимками текущих карточек. */
  @Get() async list(@Query() query: Record<string, unknown>) {
    const { limit, cursor } = parseReviewPage(query);
    const rows = await this.prisma.csvReview.findMany({
      where: reviewWhere(cursor),
      orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    const items = await Promise.all(
      rows.slice(0, limit).map(async (review) => ({
        ...review,
        snapshot: review.supplierId ? await supplierSnapshot(this.prisma, review.supplierId) : null,
      })),
    );
    return { items, nextCursor: reviewNextCursor(rows, limit) };
  }
  /** Принимает выбранные сведения из CSV или отклоняет версию строки. */
  @Post(':id/decision') async decide(@Param('id') id: string, @Body() body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new BadRequestException('Некорректное решение');
    const data = body as Record<string, unknown>;
    if (data.decision === 'reject') {
      if (Object.keys(data).length !== 1) throw new BadRequestException('Некорректное решение');
      const result = await this.prisma.csvReview.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'REJECTED', decision: { action: 'reject' }, decidedAt: new Date() },
      });
      if (!result.count) throw new ConflictException('Запись уже обработана или не найдена');
      return { status: 'REJECTED' };
    }
    if (
      data.decision !== 'accept' ||
      Object.keys(data).some((k) => !['decision', 'fields', 'version'].includes(k)) ||
      typeof data.version !== 'string' ||
      !Array.isArray(data.fields) ||
      !data.fields.length ||
      data.fields.some((f) => typeof f !== 'string' || !allowed.includes(f as Field)) ||
      new Set(data.fields).size !== data.fields.length
    )
      throw new BadRequestException('Выберите сведения для сохранения');
    const fields = data.fields as Field[];
    if (fields.includes('product') && fields.includes('product_price'))
      throw new BadRequestException('Выберите создание товара или обновление цены');
    await this.prisma.$transaction(
      async (tx) => {
        const review = await tx.csvReview.findUnique({ where: { id } });
        if (!review || review.status !== 'PENDING' || !review.supplierId)
          throw new ConflictException('Запись уже обработана или поставщик удалён');
        const snapshot = await supplierSnapshot(tx, review.supplierId);
        if (!snapshot || snapshot.version !== data.version)
          throw new ConflictException(
            'Карточка изменилась; обновите страницу и проверьте данные заново',
          );
        const row = validRow(review.rawData);
        if (csvHash(row) !== review.contentHash)
          throw new ConflictException('Исходная строка изменилась');
        if (row.inn && snapshot.current.inn && row.inn !== snapshot.current.inn)
          throw new ConflictException('ИНН поставщика изменился');
        for (const field of fields)
          if (
            !(field === 'product'
              ? row.product_name
              : field === 'product_price'
                ? row.price_from
                : row[field])
          )
            throw new BadRequestException(`Поле ${field} в CSV пустое`);
        const existingImport = await tx.csvImportRecord.findUnique({
          where: {
            sourceName_externalId: { sourceName: review.sourceName, externalId: review.externalId },
          },
        });
        if (existingImport && existingImport.supplierId !== review.supplierId)
          throw new ConflictException('Идентификатор источника уже связан с другим поставщиком');
        let source = await tx.sourceRecord.findUnique({
          where: {
            supplierId_sourceUrl: { supplierId: review.supplierId, sourceUrl: review.sourceUrl },
          },
        });
        if (source && source.sourceName !== review.sourceName)
          throw new ConflictException('Ссылка уже принадлежит другому источнику');
        if (!source)
          source = await tx.sourceRecord.create({
            data: {
              supplierId: review.supplierId,
              sourceName: review.sourceName,
              sourceUrl: review.sourceUrl,
              externalId: review.externalId,
              collectedAt: new Date(),
              status: 'NEEDS_REVIEW',
            },
          });
        const update: Prisma.SupplierUpdateInput = {};
        if (fields.includes('website')) update.website = row.website;
        if (fields.includes('delivery_terms')) update.deliveryTerms = row.delivery_terms;
        if (fields.includes('min_order_value')) {
          update.minOrderValue = row.min_order_value;
          update.minOrderUnit = row.min_order_unit || null;
        }
        if (Object.keys(update).length)
          await tx.supplier.update({ where: { id: review.supplierId }, data: update });
        for (const field of ['phone', 'email'] as const)
          if (fields.includes(field)) {
            const type = field === 'phone' ? 'PHONE' : 'EMAIL';
            if (
              !(await tx.contact.findFirst({
                where: { supplierId: review.supplierId, type, value: row[field] },
              }))
            )
              await tx.contact.create({
                data: { supplierId: review.supplierId, type, value: row[field] },
              });
          }
        if (fields.includes('delivery_regions')) {
          const names = [
            ...new Set(
              row.delivery_regions
                .split('|')
                .map((v) => v.trim())
                .filter(Boolean),
            ),
          ];
          const found = await tx.region.findMany({ where: { name: { in: names } } });
          if (names.length !== found.length)
            throw new ConflictException('Один из регионов доставки не найден в справочнике');
          for (const region of found)
            await tx.supplierRegion.upsert({
              where: {
                supplierId_regionId: { supplierId: review.supplierId, regionId: region.id },
              },
              create: { supplierId: review.supplierId, regionId: region.id },
              update: {},
            });
        }
        let offerId: string | undefined;
        if (fields.includes('product')) {
          const category = await tx.category.findUnique({ where: { slug: row.category_slug } });
          if (!category) throw new ConflictException('Категория отсутствует в базе');
          if (
            await tx.productOffer.findFirst({
              where: {
                supplierId: review.supplierId,
                name: { equals: row.product_name, mode: 'insensitive' },
              },
            })
          )
            throw new ConflictException(
              'Такое предложение уже существует; автоматическая замена цены не поддерживается',
            );
          const offer = await tx.productOffer.create({
            data: {
              supplierId: review.supplierId,
              categoryId: category.id,
              name: row.product_name,
              priceFrom: row.price_from || null,
              priceUnit: row.price_unit || null,
            },
          });
          offerId = offer.id;
          await tx.supplierCategory.upsert({
            where: {
              supplierId_categoryId: { supplierId: review.supplierId, categoryId: category.id },
            },
            create: { supplierId: review.supplierId, categoryId: category.id },
            update: {},
          });
        }
        if (fields.includes('product_price')) {
          const matches = await tx.productOffer.findMany({
            where: {
              supplierId: review.supplierId,
              name: { equals: row.product_name, mode: 'insensitive' },
            },
          });
          if (matches.length !== 1)
            throw new ConflictException(
              'Для изменения цены нужно ровно одно предложение с таким названием',
            );
          offerId = matches[0].id;
          await tx.productOffer.update({
            where: { id: offerId },
            data: { priceFrom: row.price_from, priceUnit: row.price_unit || null },
          });
        }
        const fieldTypes = {
          website: 'WEBSITE',
          phone: 'PHONE',
          email: 'EMAIL',
          delivery_terms: 'DELIVERY_TERMS',
          delivery_regions: 'DELIVERY_REGIONS',
          min_order_value: 'MIN_ORDER',
        } as const;
        for (const field of fields)
          if (field !== 'product' && field !== 'product_price')
            await tx.supplierFieldObservation.create({
              data: {
                supplierId: review.supplierId,
                sourceId: source.id,
                field: fieldTypes[field],
                availability: 'AVAILABLE',
                observedValue:
                  field === 'min_order_value'
                    ? { value: row.min_order_value, unit: row.min_order_unit }
                    : row[field],
                note: 'Принято вручную из CSV',
              },
            });
        if (offerId && row.price_from)
          await tx.supplierFieldObservation.create({
            data: {
              supplierId: review.supplierId,
              sourceId: source.id,
              offerId,
              field: 'PRICE',
              availability: 'AVAILABLE',
              observedValue: { value: row.price_from, unit: row.price_unit },
              note: 'Принято вручную из CSV',
            },
          });
        await tx.csvImportRecord.upsert({
          where: {
            sourceName_externalId: { sourceName: review.sourceName, externalId: review.externalId },
          },
          create: {
            sourceName: review.sourceName,
            externalId: review.externalId,
            supplierId: review.supplierId,
            contentHash: review.contentHash,
            createdSupplier: false,
          },
          update: { contentHash: review.contentHash },
        });
        const decided = await tx.csvReview.updateMany({
          where: { id, status: 'PENDING' },
          data: {
            status: 'APPROVED',
            decision: {
              action: 'accept',
              fields,
              previous: snapshot.current as unknown as Prisma.InputJsonValue,
            },
            decidedAt: new Date(),
          },
        });
        if (!decided.count) throw new ConflictException('Запись уже обработана');
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { status: 'APPROVED' };
  }
}

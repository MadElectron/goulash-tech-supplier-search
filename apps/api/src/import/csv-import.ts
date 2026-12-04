import { createHash } from 'node:crypto';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { columns, parseSupplierCsv, type SupplierCsvRow } from './csv-validate';

type Db = Prisma.TransactionClient;
type Decision = {
  status: 'ready' | 'unchanged' | 'conflict';
  reason?: string;
  supplierId?: string;
};
/** Формирует составной идентификатор строки источника. */
const identity = (row: SupplierCsvRow) => JSON.stringify([row.source_name, row.external_id]);
// Порядок колонок фиксирует версию строки: повторный импорт не создаст дубль.
/** Вычисляет хеш содержимого строки в фиксированном порядке колонок. */
export const csvHash = (row: SupplierCsvRow) =>
  createHash('sha256')
    .update(JSON.stringify(columns.map((c) => row[c])))
    .digest('hex');
/** Извлекает уникальные непустые названия регионов доставки из строки CSV. */
const regions = (row: SupplierCsvRow) => [
  ...new Set(
    row.delivery_regions
      .split('|')
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];

/** Проверяет справочники, повторный импорт и возможное совпадение поставщика. */
async function inspect(db: Db, row: SupplierCsvRow): Promise<Decision> {
  const existing = await db.csvImportRecord.findUnique({
    where: {
      sourceName_externalId: {
        sourceName: row.source_name,
        externalId: row.external_id,
      },
    },
  });
  if (existing)
    return existing.contentHash === csvHash(row)
      ? { status: 'unchanged', reason: 'Эта запись уже импортирована' }
      : {
          status: 'conflict',
          reason: 'Запись источника изменилась; требуется ручная проверка',
          supplierId: existing.supplierId,
        };
  if (!(await db.category.findUnique({ where: { slug: row.category_slug } })))
    return { status: 'conflict', reason: 'Категория отсутствует в базе' };
  const regionNames = regions(row);
  if (regionNames.length) {
    const found = await db.region.findMany({
      where: { name: { in: regionNames } },
      select: { name: true },
    });
    const missing = regionNames.filter((name) => !found.some((r) => r.name === name));
    if (missing.length)
      return {
        status: 'conflict',
        reason: `Неизвестные регионы доставки: ${missing.join(', ')}`,
      };
  }
  if (row.inn) {
    const supplier = await db.supplier.findUnique({ where: { inn: row.inn } });
    if (supplier)
      return {
        status: 'conflict',
        reason: 'Поставщик с таким ИНН уже существует',
        supplierId: supplier.id,
      };
  }
  if (!row.inn) {
    const matches = await db.supplier.findMany({
      where: { name: { equals: row.supplier_name, mode: 'insensitive' } },
      take: 2,
    });
    if (matches.length)
      return {
        status: 'conflict',
        reason: 'Возможное совпадение по названию без ИНН',
        ...(matches.length === 1 ? { supplierId: matches[0].id } : {}),
      };
  }
  return { status: 'ready' };
}

/**
 * Проверяет строки CSV и при подтверждении сохраняет записи или отправляет конфликты на проверку.
 * @param prisma Подключение к базе данных.
 * @param text Содержимое CSV.
 * @param commit При true сохраняет строки; при false выполняет только предпросмотр.
 * @returns Результаты обработки с указанием статуса каждой строки.
 */
export async function processCsv(prisma: PrismaClient, text: string, commit: boolean) {
  const parsed = parseSupplierCsv(text);
  const results: { row: number; status: string; reason?: string }[] = [];
  for (const row of new Set(parsed.errors.map((e) => e.row)))
    results.push({
      row,
      status: 'invalid',
      reason: parsed.errors
        .filter((e) => e.row === row)
        .map((e) => `${e.field}: ${e.message}`)
        .join('; '),
    });
  const ids = new Map<string, number>(),
    inns = new Map<string, number>(),
    names = new Map<string, number>();
  for (const { data } of parsed.rows) {
    const id = identity(data);
    ids.set(id, (ids.get(id) ?? 0) + 1);
    if (data.inn) inns.set(data.inn, (inns.get(data.inn) ?? 0) + 1);
    const name = data.supplier_name.toLocaleLowerCase('ru');
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  for (const { row, data } of parsed.rows) {
    let reason =
      ids.get(identity(data))! > 1
        ? 'Повторяется идентификатор источника в файле'
        : data.inn &&
            inns.get(data.inn)! > 1 &&
            !(await prisma.supplier.findUnique({ where: { inn: data.inn } }))
          ? 'ИНН повторяется в файле'
          : !data.inn && names.get(data.supplier_name.toLocaleLowerCase('ru'))! > 1
            ? 'Повторяется название без ИНН в файле'
            : '';
    if (reason) {
      results.push({ row, status: 'conflict', reason });
      continue;
    }
    try {
      if (!commit) {
        results.push({ row, ...(await inspect(prisma, data)) });
        continue;
      }
      // Повторная проверка внутри транзакции учитывает изменения после предпросмотра.
      const result = await prisma.$transaction(
        async (tx) => {
          const decision = await inspect(tx, data);
          if (decision.status !== 'ready') {
            if (decision.status === 'conflict' && decision.supplierId) {
              const contentHash = csvHash(data);
              const key = {
                sourceName: data.source_name,
                externalId: data.external_id,
                contentHash,
              };
              const previous = await tx.csvReview.findUnique({
                where: { sourceName_externalId_contentHash: key },
              });
              if (!previous) {
                await tx.csvReview.updateMany({
                  where: {
                    sourceName: data.source_name,
                    externalId: data.external_id,
                    status: 'PENDING',
                  },
                  data: {
                    status: 'REJECTED',
                    decision: { reason: 'Заменена более новой версией файла' },
                    decidedAt: new Date(),
                  },
                });
                await tx.csvReview.create({
                  data: {
                    ...key,
                    sourceUrl: data.source_url,
                    rawData: data,
                    reason: decision.reason!,
                    supplierId: decision.supplierId,
                  },
                });
              }
              return {
                ...decision,
                reason:
                  previous?.status === 'REJECTED'
                    ? 'Эта версия уже отклонена при проверке'
                    : previous?.status === 'APPROVED'
                      ? 'Эта версия уже обработана'
                      : `${decision.reason}; сохранено для проверки`,
              };
            }
            return decision;
          }
          const category = await tx.category.findUniqueOrThrow({
            where: { slug: data.category_slug },
          });
          const deliveryRegions = await tx.region.findMany({
            where: { name: { in: regions(data) } },
          });
          const now = new Date();
          const supplier = await tx.supplier.create({
            data: {
              name: data.supplier_name,
              inn: data.inn || null,
              type: 'UNKNOWN',
              city: data.city || null,
              region: data.region || null,
              website: data.website || null,
              sourceName: data.source_name,
              sourceUrl: data.source_url,
              sourceCollectedAt: now,
              deliveryTerms: data.delivery_terms || null,
              minOrderValue: data.min_order_value || null,
              minOrderUnit: data.min_order_unit || null,
              priceFrom: data.price_from || null,
              priceUnit: data.price_unit || null,
              categories: { create: { categoryId: category.id } },
              regions: {
                create: deliveryRegions.map((region) => ({
                  regionId: region.id,
                })),
              },
              contacts: {
                create: [
                  ...(data.phone ? [{ type: 'PHONE' as const, value: data.phone }] : []),
                  ...(data.email ? [{ type: 'EMAIL' as const, value: data.email }] : []),
                ],
              },
              offers: {
                create: {
                  name: data.product_name,
                  categoryId: category.id,
                  priceFrom: data.price_from || null,
                  priceUnit: data.price_unit || null,
                },
              },
              sources: {
                create: {
                  sourceName: data.source_name,
                  sourceUrl: data.source_url,
                  externalId: data.external_id,
                  collectedAt: now,
                  status: 'NEEDS_REVIEW',
                },
              },
            },
          });
          await tx.csvImportRecord.create({
            data: {
              sourceName: data.source_name,
              externalId: data.external_id,
              contentHash: csvHash(data),
              supplierId: supplier.id,
            },
          });
          return { status: 'created' as const };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      results.push({ row, ...result });
    } catch (error) {
      reason =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
          ? 'Конфликт при одновременном импорте; повторите проверку'
          : 'Ошибка сохранения строки';
      results.push({ row, status: 'error', reason });
    }
  }
  results.sort((a, b) => a.row - b.row);
  return { mode: commit ? 'import' : 'preview', total: parsed.total, results };
}

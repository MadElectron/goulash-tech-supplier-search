import { Prisma, PrismaClient } from '../generated/prisma/client';

const sourceName = 'Russia Expo';
type Row = Record<string, unknown>;
type Prepared = {
  name: string;
  legalName: string | null;
  inn: string | null;
  website: string | null;
  url: string;
  product: string;
  slug: string;
};
const rules: [string, RegExp][] = [
  ['seafood', /рыб|морепродукт|кревет|лосос|fish|seafood/i],
  ['dairy', /молок|молочн|сыр[аыов]|сливк|milk|dairy|cheese/i],
  ['meat-poultry', /мясн|мясо|птиц|курин|meat|poultry/i],
  ['beverages', /напит|минеральн.{0,10}вод|сок[иов]|кофе|чай|beverage|drink|coffee|\btea\b/i],
  ['confectionery', /кондитер|шоколад|конфет|печень|confectionery|chocolate/i],
  ['grain-flour', /мука|мук[аиу]|круп[аы]|макарон|flour|cereals/i],
  ['produce', /овощ|фрукт|ягод|vegetable|fruit|berries/i],
  [
    'oils-fats',
    /растительн.{0,10}масл|подсолнечн.{0,10}масл|маргарин|спецжир|vegetable oil|sunflower oil|margarine|specialty fats/i,
  ],
  ['spices-sauces', /специ|пряност|соус|spices|sauce/i],
  ['ingredients', /ингредиент|стабилизатор|пектин|ingredients/i],
  ['frozen', /заморож|замороз|frozen/i],
];
/** Возвращает обрезанную строку или пустое значение для неподходящего типа. */
const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
/** Нормализует безопасную HTTP(S)-ссылку или возвращает null. */
function httpUrl(value: unknown): string | null {
  try {
    const url = new URL(str(value));
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
/**
 * Проверяет запись Russia Expo и подготавливает категорию либо причину ручной проверки.
 * @param row Исходная запись каталога.
 * @param chosenSlug Категория, выбранная вручную при проверке.
 * @returns Подготовленную запись, причину проверки или признак неподходящей категории.
 */
export function prepare(
  row: unknown,
  chosenSlug?: string,
): {
  item?: Prepared;
  review?: { url: string; name: string };
  reason?: string;
  irrelevant?: boolean;
} {
  if (!row || typeof row !== 'object' || Array.isArray(row))
    return { reason: 'Запись не является объектом' };
  const r = row as Row;
  const category = str(r.category);
  if (!['Food & beverages', 'Packaging'].includes(category)) return { irrelevant: true };
  const name = str(r.brand) || str(r.legal_name),
    product = str(r.product_ru) || str(r.product_en),
    url = httpUrl(r.page);
  if (!name || !product || !url || new URL(url).hostname !== 'russiaexpo.org')
    return { reason: 'Не указаны название, товар или корректная ссылка на источник' };
  const text = `${str(r.product_ru)} ${str(r.product_en)}`;
  const rawInn = str(r.inn);
  if (rawInn && !/^(\d{10}|\d{12})$/.test(rawInn)) return { reason: `Некорректный ИНН: ${name}` };
  const isPackaging =
    category === 'Packaging' ||
    /упаков|тар[аыыуе]|форм[аы] для выпеч|пекарск.{0,15}бумаг|packaging|baking (?:paper|mould|mold)/i.test(
      text,
    );
  const foodContext = /пищ|продукт|напит|выпеч|кондитер|пекар|food|beverage|baking|bakery/i.test(
    `${text} ${str(r.looking_for)}`,
  );
  const slugs = chosenSlug
    ? [chosenSlug]
    : isPackaging
      ? foodContext
        ? ['packaging']
        : []
      : rules.filter(([, regex]) => regex.test(text)).map(([slug]) => slug);
  if (slugs.length !== 1)
    return { review: { url, name }, reason: `Категория требует ручной проверки: ${name}` };
  return {
    item: {
      name,
      legalName: str(r.legal_name) || null,
      inn: rawInn || null,
      website: httpUrl(r.website),
      url,
      product,
      slug: slugs[0],
    },
  };
}

/**
 * Импортирует ограниченную выборку каталога Russia Expo и возвращает отчёт обработки.
 * @param prisma Подключение к базе данных.
 * @param catalog Данные каталога с массивом companies.
 * @param limit Максимальное число рассматриваемых подходящих записей.
 * @param manual Параметры подтверждения отдельной записи оператором.
 * @returns Счётчики созданных, обновлённых и пропущенных записей и ошибки.
 */
export async function importCatalog(
  prisma: PrismaClient,
  catalog: unknown,
  limit: number,
  manual?: { reviewId: string; slug: string },
) {
  if (!catalog || typeof catalog !== 'object' || !Array.isArray((catalog as Row).companies))
    throw new Error('Неверный формат каталога: ожидается массив companies');
  const report = {
    examined: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    review: 0,
    errors: [] as string[],
  };
  for (const row of (catalog as { companies: unknown[] }).companies) {
    const prepared = prepare(row, manual?.slug);
    if (prepared.irrelevant) continue;
    if (report.examined >= limit) break;
    report.examined++;
    const rowUrl = prepared.item?.url ?? prepared.review?.url;
    // Принятые и отклонённые вручную решения не перезаписываются очередным импортом.
    if (rowUrl && !manual) {
      const existingDecision = await prisma.importReview.findUnique({
        where: { sourceName_sourceUrl: { sourceName, sourceUrl: rowUrl } },
      });
      if (existingDecision && existingDecision.status !== 'PENDING') continue;
    }
    if (!prepared.item) {
      report.skipped++;
      report.errors.push(prepared.reason!);
      if (prepared.review) {
        const review = prepared.review;
        try {
          await prisma.$transaction(async (tx) => {
            await tx.importReview.upsert({
              where: { sourceName_sourceUrl: { sourceName, sourceUrl: review.url } },
              create: {
                sourceName,
                sourceUrl: review.url,
                reason: prepared.reason!,
                rawData: row as Prisma.InputJsonValue,
              },
              update: {
                reason: prepared.reason!,
                rawData: row as Prisma.InputJsonValue,
                observedAt: new Date(),
              },
            });
            const source = await tx.sourceRecord.findFirst({
              where: { sourceName, sourceUrl: review.url },
              include: { supplier: { include: { offers: true } } },
            });
            if (
              source &&
              source.supplier.sourceName === sourceName &&
              source.supplier.sourceUrl === review.url &&
              source.supplier.offers.length === 1
            ) {
              const offer = source.supplier.offers[0];
              if (offer.categoryId) {
                await tx.productOffer.update({
                  where: { id: offer.id },
                  data: { categoryId: null },
                });
                await tx.supplierCategory.deleteMany({
                  where: { supplierId: source.supplierId, categoryId: offer.categoryId },
                });
              }
              await tx.sourceRecord.update({
                where: { id: source.id },
                data: { status: 'NEEDS_REVIEW' },
              });
            }
          });
          report.review++;
        } catch (error) {
          report.errors.push(
            `Не удалось сохранить для проверки ${review.name}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      continue;
    }
    const item = prepared.item;
    try {
      const result = await prisma.$transaction(async (tx) => {
        const existingSource = await tx.sourceRecord.findFirst({
          where: { sourceName, sourceUrl: item.url },
          include: { supplier: true },
        });
        if (
          !existingSource &&
          item.inn &&
          (await tx.supplier.findUnique({ where: { inn: item.inn } }))
        )
          return 'conflict';
        if (existingSource && item.inn && existingSource.supplier.inn !== item.inn)
          return 'conflict';
        const category = await tx.category.findUnique({ where: { slug: item.slug } });
        if (!category) throw new Error(`Нет категории ${item.slug}; сначала заполните справочники`);
        const now = new Date();
        // Atria sold Pit-Product in 2021; keep the source URL as evidence, not as a supplier contact.
        const disputedWebsite =
          item.inn === '4703058668' &&
          item.website &&
          ['atria.com', 'www.atria.com'].includes(new URL(item.website).hostname);
        const website = disputedWebsite ? null : item.website;
        const websiteObservation = {
          field: 'WEBSITE' as const,
          availability: item.website ? ('AVAILABLE' as const) : ('UNKNOWN' as const),
          ...(item.website ? { observedValue: item.website } : {}),
          ...(disputedWebsite
            ? {
                note: 'Ссылка требует проверки: Atria продала ООО «ПИТ-ПРОДУКТ» в 2021 году; https://www.atria.com/en/newsroom/2021/the-divestment-of-atrias-russian-subsidiary-ooo-pit-product-has-been-completed/',
              }
            : {}),
        };
        if (!existingSource) {
          await tx.supplier.create({
            data: {
              name: item.name,
              legalName: item.legalName,
              inn: item.inn,
              website,
              type: 'UNKNOWN',
              city: null,
              region: null,
              sourceName,
              sourceUrl: item.url,
              sourceCollectedAt: now,
              categories: { create: { categoryId: category.id } },
              offers: { create: { name: item.product, categoryId: category.id } },
              sources: {
                create: {
                  sourceName,
                  sourceUrl: item.url,
                  externalId: item.url,
                  collectedAt: now,
                  status: 'NEEDS_REVIEW',
                  observations: {
                    create: [
                      ...(
                        [
                          'PRICE',
                          'MIN_ORDER',
                          'PHONE',
                          'EMAIL',
                          'DELIVERY_TERMS',
                          'DELIVERY_REGIONS',
                          'CERTIFICATES',
                        ] as const
                      ).map((field) => ({ field, availability: 'UNKNOWN' as const })),
                      websiteObservation,
                    ],
                  },
                },
              },
            },
          });
          if (manual)
            await tx.importReview.update({
              where: { id: manual.reviewId, status: 'PENDING', sourceUrl: item.url },
              data: { status: 'APPROVED', categorySlug: item.slug, decidedAt: now },
            });
          else
            await tx.importReview.deleteMany({
              where: { sourceName, sourceUrl: item.url, status: 'PENDING' },
            });
          return 'created';
        }
        // Only refresh the one offer created by this importer; refuse ambiguous records.
        if (
          existingSource.supplier.sourceName !== sourceName ||
          existingSource.supplier.sourceUrl !== item.url
        )
          return 'conflict';
        const offers = await tx.productOffer.findMany({
          where: { supplierId: existingSource.supplierId },
        });
        if (offers.length !== 1) return 'conflict';
        await tx.productOffer.update({
          where: { id: offers[0].id },
          data: { name: item.product, categoryId: category.id },
        });
        await tx.supplierCategory.upsert({
          where: {
            supplierId_categoryId: {
              supplierId: existingSource.supplierId,
              categoryId: category.id,
            },
          },
          create: { supplierId: existingSource.supplierId, categoryId: category.id },
          update: {},
        });
        if (offers[0].categoryId && offers[0].categoryId !== category.id)
          await tx.supplierCategory.deleteMany({
            where: { supplierId: existingSource.supplierId, categoryId: offers[0].categoryId },
          });
        const manuallyAcceptedWebsite = await tx.supplierFieldObservation.findFirst({
          where: {
            supplierId: existingSource.supplierId,
            field: 'WEBSITE',
            note: 'Принято вручную из CSV',
          },
          select: { id: true },
        });
        await tx.supplier.update({
          where: { id: existingSource.supplierId },
          data: {
            name: item.name,
            legalName: item.legalName,
            website:
              manuallyAcceptedWebsite ||
              (disputedWebsite &&
                existingSource.supplier.website &&
                existingSource.supplier.website !== item.website)
                ? existingSource.supplier.website
                : website,
            sourceCollectedAt: now,
          },
        });
        await tx.supplierFieldObservation.deleteMany({
          where: { sourceId: existingSource.id, field: 'WEBSITE', offerId: null },
        });
        await tx.supplierFieldObservation.create({
          data: {
            supplierId: existingSource.supplierId,
            sourceId: existingSource.id,
            ...websiteObservation,
          },
        });
        await tx.sourceRecord.update({
          where: { id: existingSource.id },
          data: { collectedAt: now, status: 'NEEDS_REVIEW' },
        });
        if (manual)
          await tx.importReview.update({
            where: { id: manual.reviewId, status: 'PENDING', sourceUrl: item.url },
            data: { status: 'APPROVED', categorySlug: item.slug, decidedAt: now },
          });
        else
          await tx.importReview.deleteMany({
            where: { sourceName, sourceUrl: item.url, status: 'PENDING' },
          });
        return 'updated';
      });
      if (result === 'conflict') {
        report.skipped++;
        report.errors.push(`ИНН уже принадлежит другой записи: ${item.name}`);
      } else report[result]++;
    } catch (error) {
      report.skipped++;
      report.errors.push(`${item.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return report;
}

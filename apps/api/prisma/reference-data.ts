import { PrismaClient } from '../src/generated/prisma/client';

export const categories = [
  ['Молочная продукция', 'dairy'],
  ['Мясо и птица', 'meat-poultry'],
  ['Рыба и морепродукты', 'seafood'],
  ['Овощи, фрукты и ягоды', 'produce'],
  ['Крупы, мука и макароны', 'grain-flour'],
  ['Напитки', 'beverages'],
  ['Кондитерские изделия', 'confectionery'],
  ['Замороженная продукция', 'frozen'],
  ['Пищевые ингредиенты', 'ingredients'],
  ['Упаковка для пищевой продукции', 'packaging'],
  ['Специи и соусы', 'spices-sauces'],
  ['Масложировая продукция', 'oils-fats'],
] as const;

export const regionData = [
  ['Москва', 'Центральный'],
  ['Московская область', 'Центральный'],
  ['Санкт-Петербург', 'Северо-Западный'],
  ['Ленинградская область', 'Северо-Западный'],
  ['Краснодарский край', 'Южный'],
  ['Ростовская область', 'Южный'],
  ['Республика Татарстан', 'Приволжский'],
  ['Свердловская область', 'Уральский'],
  ['Новосибирская область', 'Сибирский'],
  ['Приморский край', 'Дальневосточный'],
] as const;

/**
 * Добавляет недостающие справочные категории и регионы в одной транзакции.
 * @param prisma Подключение к базе данных.
 * @returns Количество добавленных категорий и регионов.
 */
export async function ensureReferenceData(prisma: PrismaClient) {
  return prisma.$transaction(async (tx) => {
    const addedCategories = await tx.category.createMany({
      data: categories.map(([name, slug]) => ({ name, slug })),
      skipDuplicates: true,
    });
    const present = await tx.category.findMany({
      where: { slug: { in: categories.map(([, slug]) => slug) } },
      select: { slug: true },
    });
    const missing = categories.filter(([, slug]) => !present.some((item) => item.slug === slug));
    if (missing.length)
      throw new Error(
        `Не удалось добавить категории: ${missing.map(([name, slug]) => `${name} (${slug})`).join(', ')}. Возможно, название уже используется другим кодом.`,
      );
    const addedRegions = await tx.region.createMany({
      data: regionData.map(([name, federalDistrict]) => ({ name, federalDistrict })),
      skipDuplicates: true,
    });
    return { addedCategories: addedCategories.count, addedRegions: addedRegions.count };
  });
}

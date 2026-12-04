import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/** Выводит сводную заполненность активных карточек по источникам без личных данных. */
async function main() {
  if (!process.env.DATABASE_URL) throw new Error('Не задан DATABASE_URL');
  const url = process.env.DATABASE_URL;
  const prisma = new PrismaClient({
    adapter: new PrismaPg(
      { connectionString: url },
      { schema: new URL(url).searchParams.get('schema') ?? 'public' },
    ),
  });
  try {
    const suppliers = await prisma.supplier.findMany({
      where: { isActive: true },
      select: {
        sourceName: true,
        sourceUrl: true,
        city: true,
        type: true,
        minOrderValue: true,
        deliveryTerms: true,
        website: true,
        contacts: { select: { type: true, value: true } },
        offers: { select: { priceFrom: true } },
        _count: { select: { regions: true, certificates: true } },
      },
    });
    type Counts = {
      total: number;
      city: number;
      type: number;
      minOrder: number;
      delivery: number;
      documents: number;
      phoneOrEmail: number;
      website: number;
      price: number;
    };
    const groups = new Map<string, Counts>();
    for (const supplier of suppliers) {
      const demo =
        (supplier.sourceName === 'Демонстрационный набор MVP' &&
          supplier.sourceUrl === 'https://example.com/demo-data') ||
        (['Демонстрационный источник', 'Тест проверки CSV'].includes(supplier.sourceName) &&
          supplier.sourceUrl === 'https://example.com/supplier');
      const name = demo ? `${supplier.sourceName} (демо)` : supplier.sourceName;
      const count = groups.get(name) ?? {
        total: 0,
        city: 0,
        type: 0,
        minOrder: 0,
        delivery: 0,
        documents: 0,
        phoneOrEmail: 0,
        website: 0,
        price: 0,
      };
      count.total++;
      if (supplier.city?.trim()) count.city++;
      if (supplier.type !== 'UNKNOWN') count.type++;
      if (supplier.minOrderValue !== null) count.minOrder++;
      if (supplier.deliveryTerms?.trim() || supplier._count.regions) count.delivery++;
      if (supplier._count.certificates) count.documents++;
      if (
        supplier.contacts.some(
          (contact) => ['PHONE', 'EMAIL'].includes(contact.type) && contact.value.trim(),
        )
      )
        count.phoneOrEmail++;
      if (supplier.website?.trim() && !(demo && supplier.website === 'https://example.com'))
        count.website++;
      if (supplier.offers.some((offer) => offer.priceFrom !== null)) count.price++;
      groups.set(name, count);
    }
    console.log(
      JSON.stringify(
        {
          total: suppliers.length,
          sources: [...groups]
            .map(([source, counts]) => ({ source, ...counts }))
            .sort((a, b) => a.source.localeCompare(b.source, 'ru')),
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((error) => {
  console.error(`Не удалось построить сводку: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});

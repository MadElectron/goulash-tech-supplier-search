import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, SupplierType, VerificationStatus } from '../src/generated/prisma/client';
import { categories, regionData } from './reference-data';

const adapter = new PrismaPg(
  { connectionString: process.env.DATABASE_URL! },
  { schema: new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? 'public' },
);
const prisma = new PrismaClient({ adapter });

type DemoSupplier = {
  name: string;
  city: string;
  region: string;
  type: SupplierType;
  category: string;
  product: string;
  price: number;
  unit: string;
  min: number;
  minUnit: string;
  delivery: string;
  regions: string[];
  certified: boolean;
};

const suppliers: DemoSupplier[] = [
  {
    name: 'Северный Урожай',
    city: 'Москва',
    region: 'Москва',
    type: 'WHOLESALER',
    category: 'produce',
    product: 'Замороженная малина и клубника',
    price: 310,
    unit: '₽/кг',
    min: 20,
    minUnit: 'кг',
    delivery: 'Москва и МО, от 25 000 ₽ — бесплатно',
    regions: ['Москва', 'Московская область'],
    certified: true,
  },
  {
    name: 'Ягодный Контур',
    city: 'Краснодар',
    region: 'Краснодарский край',
    type: 'MANUFACTURER',
    category: 'frozen',
    product: 'Шоковая заморозка ягод',
    price: 285,
    unit: '₽/кг',
    min: 100,
    minUnit: 'кг',
    delivery: 'Отгрузка со склада, доставка ТК',
    regions: ['Москва', 'Краснодарский край', 'Ростовская область'],
    certified: true,
  },
  {
    name: 'ФудЛайн Дистрибьюшн',
    city: 'Москва',
    region: 'Москва',
    type: 'DISTRIBUTOR',
    category: 'dairy',
    product: 'Сыры для HoReCa',
    price: 690,
    unit: '₽/кг',
    min: 15,
    minUnit: 'кг',
    delivery: 'На следующий день в пределах МКАД',
    regions: ['Москва', 'Московская область'],
    certified: true,
  },
  {
    name: 'Волжская Мельница',
    city: 'Казань',
    region: 'Республика Татарстан',
    type: 'MANUFACTURER',
    category: 'grain-flour',
    product: 'Мука пшеничная высший сорт',
    price: 42,
    unit: '₽/кг',
    min: 250,
    minUnit: 'кг',
    delivery: 'Палетные поставки по РФ',
    regions: ['Москва', 'Республика Татарстан', 'Свердловская область'],
    certified: true,
  },
  {
    name: 'Морской Резерв',
    city: 'Санкт-Петербург',
    region: 'Санкт-Петербург',
    type: 'DISTRIBUTOR',
    category: 'seafood',
    product: 'Лосось и морепродукты замороженные',
    price: 820,
    unit: '₽/кг',
    min: 10,
    minUnit: 'кг',
    delivery: 'Температурная доставка 0…−18 °C',
    regions: ['Москва', 'Санкт-Петербург', 'Ленинградская область'],
    certified: true,
  },
  {
    name: 'Ферма Бережная',
    city: 'Раменское',
    region: 'Московская область',
    type: 'FARM',
    category: 'dairy',
    product: 'Молоко и сливки фермерские',
    price: 96,
    unit: '₽/л',
    min: 50,
    minUnit: 'л',
    delivery: 'Собственный рефрижератор, МО',
    regions: ['Москва', 'Московская область'],
    certified: true,
  },
  {
    name: 'ЗерноОпт',
    city: 'Ростов-на-Дону',
    region: 'Ростовская область',
    type: 'WHOLESALER',
    category: 'grain-flour',
    product: 'Крупы и бобовые',
    price: 74,
    unit: '₽/кг',
    min: 500,
    minUnit: 'кг',
    delivery: 'Авто- и ж/д поставки',
    regions: ['Москва', 'Краснодарский край', 'Ростовская область'],
    certified: false,
  },
  {
    name: 'Чистая Линия Ингредиентов',
    city: 'Москва',
    region: 'Москва',
    type: 'DISTRIBUTOR',
    category: 'ingredients',
    product: 'Пектины и стабилизаторы',
    price: 940,
    unit: '₽/кг',
    min: 5,
    minUnit: 'кг',
    delivery: 'Курьером или ТК',
    regions: ['Москва', 'Московская область', 'Санкт-Петербург'],
    certified: true,
  },
  {
    name: 'УпакПрофи',
    city: 'Подольск',
    region: 'Московская область',
    type: 'MANUFACTURER',
    category: 'packaging',
    product: 'Контейнеры и стаканы для HoReCa',
    price: 6.5,
    unit: '₽/шт',
    min: 1000,
    minUnit: 'шт',
    delivery: 'Самовывоз и доставка от 15 000 ₽',
    regions: ['Москва', 'Московская область', 'Санкт-Петербург'],
    certified: true,
  },
  {
    name: 'Кубанский Сад',
    city: 'Краснодар',
    region: 'Краснодарский край',
    type: 'FARM',
    category: 'produce',
    product: 'Яблоки, груши, сезонные фрукты',
    price: 88,
    unit: '₽/кг',
    min: 100,
    minUnit: 'кг',
    delivery: 'Рефрижератором 2 раза в неделю',
    regions: ['Краснодарский край', 'Ростовская область', 'Москва'],
    certified: false,
  },
  {
    name: 'Сибирский Вкус',
    city: 'Новосибирск',
    region: 'Новосибирская область',
    type: 'MANUFACTURER',
    category: 'frozen',
    product: 'Полуфабрикаты и замороженные овощи',
    price: 180,
    unit: '₽/кг',
    min: 50,
    minUnit: 'кг',
    delivery: 'ТК по СФО, от 300 кг — РФ',
    regions: ['Новосибирская область', 'Свердловская область'],
    certified: true,
  },
  {
    name: 'Пряная Полка',
    city: 'Санкт-Петербург',
    region: 'Санкт-Петербург',
    type: 'WHOLESALER',
    category: 'spices-sauces',
    product: 'Специи и соусы для ресторанов',
    price: 350,
    unit: '₽/кг',
    min: 10,
    minUnit: 'кг',
    delivery: 'По городу день-в-день',
    regions: ['Санкт-Петербург', 'Ленинградская область'],
    certified: true,
  },
  {
    name: 'МаслоТрейд',
    city: 'Екатеринбург',
    region: 'Свердловская область',
    type: 'DISTRIBUTOR',
    category: 'oils-fats',
    product: 'Масла растительные и фритюрные смеси',
    price: 138,
    unit: '₽/л',
    min: 20,
    minUnit: 'л',
    delivery: 'Доставка по Уралу, ТК по РФ',
    regions: ['Свердловская область', 'Новосибирская область', 'Москва'],
    certified: true,
  },
  {
    name: 'Добрая Птица',
    city: 'Тверь',
    region: 'Московская область',
    type: 'MANUFACTURER',
    category: 'meat-poultry',
    product: 'Куриное филе и субпродукты',
    price: 335,
    unit: '₽/кг',
    min: 50,
    minUnit: 'кг',
    delivery: 'Охлаждённая доставка по ЦФО',
    regions: ['Москва', 'Московская область'],
    certified: true,
  },
  {
    name: 'Напитки Регионов',
    city: 'Москва',
    region: 'Москва',
    type: 'DISTRIBUTOR',
    category: 'beverages',
    product: 'Соки, вода и лимонады',
    price: 54,
    unit: '₽/шт',
    min: 100,
    minUnit: 'шт',
    delivery: 'Минимальный заказ 8 000 ₽',
    regions: ['Москва', 'Московская область'],
    certified: false,
  },
  {
    name: 'Кондитерский Дом',
    city: 'Санкт-Петербург',
    region: 'Санкт-Петербург',
    type: 'MANUFACTURER',
    category: 'confectionery',
    product: 'Десерты и выпечка для кофеен',
    price: 78,
    unit: '₽/шт',
    min: 30,
    minUnit: 'шт',
    delivery: 'Собственная доставка в радиусе 80 км',
    regions: ['Санкт-Петербург', 'Ленинградская область'],
    certified: true,
  },
  {
    name: 'Дальний Берег',
    city: 'Владивосток',
    region: 'Приморский край',
    type: 'MANUFACTURER',
    category: 'seafood',
    product: 'Креветка и морской гребешок',
    price: 1120,
    unit: '₽/кг',
    min: 20,
    minUnit: 'кг',
    delivery: 'Авиадоставка и рефконтейнер',
    regions: ['Москва', 'Приморский край', 'Санкт-Петербург'],
    certified: true,
  },
  {
    name: 'Пекарь и Ко',
    city: 'Казань',
    region: 'Республика Татарстан',
    type: 'WHOLESALER',
    category: 'ingredients',
    product: 'Дрожжи, смеси и улучшители',
    price: 265,
    unit: '₽/кг',
    min: 25,
    minUnit: 'кг',
    delivery: 'Доставка по ПФО',
    regions: ['Республика Татарстан', 'Москва'],
    certified: true,
  },
];

/** Пересоздаёт демонстрационных поставщиков и связанные данные в настроенной базе. */
async function main() {
  await prisma.supplierNote.deleteMany();
  await prisma.certificate.deleteMany();
  await prisma.productOffer.deleteMany();
  await prisma.contact.deleteMany();
  await prisma.supplierCategory.deleteMany();
  await prisma.supplierRegion.deleteMany();
  await prisma.supplier.deleteMany();

  for (const [name, slug] of categories)
    await prisma.category.upsert({ where: { slug }, update: { name }, create: { name, slug } });
  for (const [name, federalDistrict] of regionData)
    await prisma.region.upsert({
      where: { name },
      update: { federalDistrict },
      create: { name, federalDistrict },
    });

  const categoryBySlug = Object.fromEntries(
    (await prisma.category.findMany()).map((row) => [row.slug, row]),
  );
  const regionByName = Object.fromEntries(
    (await prisma.region.findMany()).map((row) => [row.name, row]),
  );

  for (const item of suppliers) {
    const category = categoryBySlug[item.category];
    const supplier = await prisma.supplier.create({
      data: {
        name: item.name,
        type: item.type,
        city: item.city,
        region: item.region,
        description: `Демонстрационный поставщик: ${item.product.toLowerCase()}.`,
        sourceName: 'Демонстрационный набор MVP',
        sourceUrl: 'https://example.com/demo-data',
        sourceCollectedAt: new Date('2026-11-20T10:00:00Z'),
        sources: {
          create: {
            sourceName: 'Демонстрационный набор MVP',
            sourceUrl: 'https://example.com/demo-data',
            collectedAt: new Date('2026-11-20T10:00:00Z'),
          },
        },
        minOrderValue: item.min,
        minOrderUnit: item.minUnit,
        priceFrom: item.price,
        priceUnit: item.unit,
        deliveryTerms: item.delivery,
        verificationStatus: item.certified
          ? VerificationStatus.DECLARED
          : VerificationStatus.UNVERIFIED,
        categories: { create: { categoryId: category.id } },
        regions: { create: item.regions.map((name) => ({ regionId: regionByName[name].id })) },
        contacts: {
          create: { type: 'WEBSITE', value: 'https://example.com', label: 'Сайт', isPrimary: true },
        },
        offers: {
          create: {
            name: item.product,
            priceFrom: item.price,
            priceUnit: item.unit,
            inStock: true,
            categoryId: category.id,
          },
        },
        certificates: item.certified
          ? { create: { type: 'Декларация соответствия', status: VerificationStatus.DECLARED } }
          : undefined,
      },
    });
    await prisma.supplierNote.create({
      data: { supplierId: supplier.id, text: 'Демо-запись для проверки поиска и сравнения.' },
    });
  }
  console.log(`Seeded ${suppliers.length} demo suppliers.`);
}

main().finally(() => prisma.$disconnect());

import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { ensureReferenceData } from './reference-data';

/** Подключает базу и добавляет отсутствующие категории и регионы без удаления данных. */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Не задан DATABASE_URL');
  const prisma = new PrismaClient({
    adapter: new PrismaPg(
      { connectionString: url },
      { schema: new URL(url).searchParams.get('schema') ?? 'public' },
    ),
  });
  try {
    console.log(JSON.stringify(await ensureReferenceData(prisma), null, 2));
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((error) => {
  console.error(
    `Ошибка заполнения справочников: ${error instanceof Error ? error.message : error}`,
  );
  process.exitCode = 1;
});

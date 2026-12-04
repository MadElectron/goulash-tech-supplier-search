import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { importCatalog } from './russia-expo';
import { fetchCatalog } from './fetch-catalog';

/** Загружает каталог Russia Expo из сети или файла и запускает импорт. */
async function main() {
  let file: string | undefined,
    limit = 30;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file' && args[i + 1]) file = args[++i];
    else if (args[i] === '--limit' && args[i + 1] && /^\d+$/.test(args[i + 1]))
      limit = Number(args[++i]);
    else throw new Error(`Неизвестный или неполный параметр: ${args[i]}`);
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
    throw new Error('Лимит должен быть от 1 до 1000');
  let raw: string;
  if (file) raw = await readFile(file, 'utf8');
  else raw = await fetchCatalog('https://russiaexpo.org/api/catalog.json');
  const catalog: unknown = JSON.parse(raw);
  if (!process.env.DATABASE_URL) throw new Error('Не задан DATABASE_URL');
  const url = process.env.DATABASE_URL;
  const prisma = new PrismaClient({
    adapter: new PrismaPg(
      { connectionString: url },
      { schema: new URL(url).searchParams.get('schema') ?? 'public' },
    ),
  });
  try {
    const report = await importCatalog(prisma, catalog, limit);
    console.log(JSON.stringify(report, null, 2));
    if (report.skipped) process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((error) => {
  console.error(`Ошибка импорта: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});

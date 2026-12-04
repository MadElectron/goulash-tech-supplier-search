import 'dotenv/config';
import { readFile, stat } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { processCsv } from './csv-import';

/** Выполняет проверку или импорт CSV согласно аргументам командной строки. */
async function main() {
  const args = process.argv.slice(2);
  if (
    (args.length !== 2 && args.length !== 3) ||
    args[0] !== '--file' ||
    !args[1] ||
    (args[2] && args[2] !== '--apply')
  )
    throw new Error('Использование: npm run csv:import -- --file <путь> [--apply]');
  if ((await stat(args[1])).size > 5 * 1024 * 1024) throw new Error('Размер файла превышает 5 МиБ');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(args[1]));
  if (!process.env.DATABASE_URL) throw new Error('Не задан DATABASE_URL');
  const url = process.env.DATABASE_URL;
  const prisma = new PrismaClient({
    adapter: new PrismaPg(
      { connectionString: url },
      { schema: new URL(url).searchParams.get('schema') ?? 'public' },
    ),
  });
  try {
    const report = await processCsv(prisma, text, args[2] === '--apply');
    console.log(JSON.stringify(report, null, 2));
    if (report.results.some((row) => ['conflict', 'invalid', 'error'].includes(row.status)))
      process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((error) => {
  console.error(`Ошибка импорта: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});

import { readFile, stat } from 'node:fs/promises';
import { validateCsv } from './csv-validate';

/** Читает CSV-файл и выводит отчёт о проверке без записи в базу. */
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--file' || !args[1])
    throw new Error('Использование: npm run csv:check -- --file <путь>');
  const file = args[1];
  if ((await stat(file)).size > 5 * 1024 * 1024) throw new Error('Размер файла превышает 5 МиБ');
  const bytes = await readFile(file);
  const result = validateCsv(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  console.log(JSON.stringify(result, null, 2));
  if (result.invalid) process.exitCode = 2;
}
main().catch((error) => {
  console.error(`Ошибка проверки: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});

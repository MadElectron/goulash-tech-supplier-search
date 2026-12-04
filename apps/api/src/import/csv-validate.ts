import { parse } from 'csv-parse/sync';

export const columns = [
  'external_id',
  'supplier_name',
  'inn',
  'product_name',
  'category_slug',
  'city',
  'region',
  'delivery_regions',
  'website',
  'phone',
  'email',
  'source_name',
  'source_url',
  'delivery_terms',
  'price_from',
  'price_unit',
  'min_order_value',
  'min_order_unit',
] as const;
type Column = (typeof columns)[number];
export type SupplierCsvRow = Record<Column, string>;
type CsvEntry = { record: string[]; info: { lines: number } };
export type RowError = { row: number; field: string; message: string };
const required: Column[] = [
  'external_id',
  'supplier_name',
  'product_name',
  'category_slug',
  'source_name',
  'source_url',
];
const categories = new Set([
  'dairy',
  'meat-poultry',
  'seafood',
  'produce',
  'grain-flour',
  'beverages',
  'confectionery',
  'frozen',
  'ingredients',
  'packaging',
  'spices-sauces',
  'oils-fats',
]);
/** Проверяет HTTP(S)-ссылку без встроенных учётных данных. */
const webUrl = (value: string) => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
};

/**
 * Разбирает CSV, проверяет заголовки и строки и собирает ошибки по полям.
 * @param text CSV в UTF-8 после декодирования.
 * @returns Число строк, подготовленные данные и ошибки по строкам и полям.
 * @throws Если файл пуст, повреждён или содержит неверные заголовки.
 */
export function parseSupplierCsv(text: string): {
  total: number;
  valid: number;
  invalid: number;
  errors: RowError[];
  rows: { row: number; data: SupplierCsvRow }[];
} {
  let parsed: CsvEntry[];
  try {
    parsed = parse(text, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      info: true,
      trim: true,
    }) as unknown as CsvEntry[];
  } catch (error) {
    throw new Error(
      `Ошибка формата CSV: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!parsed.length) throw new Error('Файл пуст: нужна строка заголовков');
  const headers = parsed[0].record;
  const duplicate = headers.filter((header, i) => headers.indexOf(header) !== i);
  const missing = columns.filter((column) => !headers.includes(column));
  const extra = headers.filter((header) => !(columns as readonly string[]).includes(header));
  if (duplicate.length || missing.length || extra.length)
    throw new Error(
      `Неверные заголовки: ${[missing.length && `нет: ${missing.join(', ')}`, extra.length && `лишние: ${extra.join(', ')}`, duplicate.length && `повторяются: ${duplicate.join(', ')}`].filter(Boolean).join('; ')}`,
    );
  if (parsed.length === 1) throw new Error('В файле нет строк с поставщиками');
  const errors: RowError[] = [];
  const rows: { row: number; data: SupplierCsvRow }[] = [];
  let invalid = 0;
  for (const entry of parsed.slice(1)) {
    const rowNumber = entry.info.lines;
    const rowErrors: RowError[] = [];
    /** Добавляет ошибку поля к результатам проверки текущей строки. */
    const fail = (field: string, message: string) =>
      rowErrors.push({ row: rowNumber, field, message });
    if (entry.record.length !== headers.length)
      fail('*', `Ожидалось полей: ${headers.length}; получено: ${entry.record.length}`);
    else {
      // Remove the spreadsheet-safety marker used by our CSV export.
      const row = Object.fromEntries(
        headers.map((key, index) => {
          const value = entry.record[index];
          return [key, /^'(?:[\t\r\n]| *[=+@\-])/.test(value) ? value.slice(1) : value];
        }),
      ) as SupplierCsvRow;
      for (const field of required) if (!row[field]) fail(field, 'Обязательное поле');
      if (row.inn && !/^(\d{10}|\d{12})$/.test(row.inn)) fail('inn', 'Ожидается 10 или 12 цифр');
      if (row.category_slug && !categories.has(row.category_slug))
        fail('category_slug', 'Неизвестная категория из стандартного справочника');
      for (const field of ['website', 'source_url'] as const)
        if (row[field] && !webUrl(row[field]))
          fail(field, 'Ожидается полный URL с http:// или https://');
      if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email))
        fail('email', 'Некорректный email');
      if (
        row.phone &&
        (!/^\+?[\d\s()\-]{6,25}$/.test(row.phone) || row.phone.replace(/\D/g, '').length < 6)
      )
        fail('phone', 'Некорректный телефон');
      for (const field of ['price_from', 'min_order_value'] as const)
        if (row[field] && (!/^\d{1,10}(?:\.\d{1,2})?$/.test(row[field]) || Number(row[field]) <= 0))
          fail(field, 'Ожидается положительное число до 10 знаков и до 2 знаков после точки');
      if (row.delivery_regions && row.delivery_regions.split('|').some((region) => !region.trim()))
        fail('delivery_regions', 'Перечислите регионы через | без пустых значений');
      if (!rowErrors.length) rows.push({ row: rowNumber, data: row });
    }
    if (rowErrors.length) {
      invalid++;
      errors.push(...rowErrors);
    }
  }
  const total = parsed.length - 1;
  return { total, valid: total - invalid, invalid, errors, rows };
}

/** Возвращает итог проверки CSV без подготовленных строк для импорта. */
export function validateCsv(text: string) {
  const { rows: _rows, ...report } = parseSupplierCsv(text);
  return report;
}

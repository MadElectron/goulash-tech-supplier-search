import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateCsv } from '../src/import/csv-validate.ts';

const sample = readFileSync('prisma/suppliers-template.csv', 'utf8');
test('шаблон с BOM, кавычками, запятой и переносом обрабатывается корректно', () => {
  assert.deepEqual(validateCsv('\uFEFF' + sample), { total: 1, valid: 1, invalid: 0, errors: [] });
  assert.equal(
    validateCsv(sample.replace('Мука пшеничная, высший сорт', 'Мука пшеничная,\nвысший сорт'))
      .valid,
    1,
  );
});
test('ошибки данных указывают строку и поле', () => {
  const csv = sample
    .replace('grain-flour', 'unknown')
    .replace('45.50', '-1')
    .replace('https://example.com/supplier', 'broken');
  const result = validateCsv(csv);
  assert.equal(result.invalid, 1);
  assert.deepEqual(result.errors.map((e) => e.field).sort(), [
    'category_slug',
    'price_from',
    'source_url',
  ]);
  assert.ok(result.errors.every((e) => e.row === 2));
});
test('отсутствующие, повторные заголовки и повреждённый CSV отклоняются', () => {
  assert.throws(
    () => validateCsv(sample.replace('supplier_name,inn', 'supplier_name,supplier_name')),
    /повторяются/,
  );
  assert.throws(
    () => validateCsv(sample.replace('source_name,source_url', 'source_name,unknown')),
    /Неверные заголовки/,
  );
  assert.throws(() => validateCsv(sample + '"незакрытая строка'), /Ошибка формата CSV/);
  assert.throws(() => validateCsv(sample.split('\n')[0]), /нет строк/);
});

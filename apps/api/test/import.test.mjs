import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepare } from '../src/import/russia-expo.ts';
import { fetchCatalog } from '../src/import/fetch-catalog.ts';

const row = (product, category = 'Food & beverages', extra = {}) => ({
  brand: 'Проверка',
  category,
  product_ru: product,
  page: 'https://russiaexpo.org/en/c/test',
  ...extra,
});

test('товар, упаковка, кофе и смешанные предложения классифицируются осторожно', () => {
  assert.equal(prepare(row('Обжаренный кофе')).item.slug, 'beverages');
  assert.equal(
    prepare(row('Бумажные формы для выпечки и кондитерских изделий')).item.slug,
    'packaging',
  );
  assert.ok(prepare(row('Пластиковая упаковка для косметики', 'Packaging')).review);
  assert.ok(prepare(row('Маргарины, спецжиры, какао-продукты, шоколад')).review);
  assert.ok(prepare(row('Пиццерии и франшиза')).review);
  assert.ok(prepare(row('Рыба', 'Food & beverages', { inn: '123' })).reason.includes('ИНН'));
});

test('повторяет временные ошибки, но не повторяет постоянный HTTP отказ', async () => {
  let calls = 0,
    waits = 0;
  const result = await fetchCatalog('https://example.org', {
    fetcher: async () =>
      ++calls === 1 ? new Response('', { status: 503 }) : new Response('{"companies":[]}'),
    wait: async () => {
      waits++;
    },
  });
  assert.equal(result, '{"companies":[]}');
  assert.equal(calls, 2);
  assert.equal(waits, 1);
  calls = 0;
  await assert.rejects(
    fetchCatalog('https://example.org', {
      fetcher: async () => {
        calls++;
        return new Response('', { status: 403 });
      },
      wait: async () => {},
    }),
    /HTTP 403/,
  );
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(
    fetchCatalog('https://example.org', {
      fetcher: async () => {
        calls++;
        throw new Error('timeout');
      },
      wait: async () => {},
    }),
    /timeout/,
  );
  assert.equal(calls, 3);
});

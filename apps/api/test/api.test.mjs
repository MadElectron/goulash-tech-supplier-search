import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { Client } from 'pg';
import 'dotenv/config';

const schema = `test_${randomUUID().replaceAll('-', '')}`;
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set('schema', schema);
const env = { ...process.env, DATABASE_URL: databaseUrl.toString(), PORT: '0' };
let server, client, base;

before(async () => {
  const push = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { env, encoding: 'utf8' });
  assert.equal(push.status, 0, push.stderr || push.stdout);
  const seed = spawnSync('npx', ['prisma', 'db', 'seed'], { env, encoding: 'utf8' });
  assert.equal(seed.status, 0, seed.stderr || seed.stdout);
  client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  // Create a category mismatch: this supplier has a dairy category but only a frozen offer.
  await client.query(`INSERT INTO "${schema}"."SupplierCategory" ("supplierId", "categoryId") SELECT s.id, c.id FROM "${schema}"."Supplier" s, "${schema}"."Category" c WHERE s.name = $1 AND c.slug = $2`, ['Ягодный Контур', 'dairy']);
  await client.query(`UPDATE "${schema}"."Supplier" SET website = $1 WHERE name = $2`, ['https://supplier.test', 'Ягодный Контур']);
  await client.query(`INSERT INTO "${schema}"."Contact" (id, "supplierId", type, value, label, "isPrimary") SELECT $1, id, 'PHONE', $2, $3, true FROM "${schema}"."Supplier" WHERE name = $4`, ['test-phone', '+70000000000', 'Отдел продаж', 'Ягодный Контур']);
  await client.query(`INSERT INTO "${schema}"."SourceRecord" (id, "supplierId", "sourceName", "sourceUrl", "collectedAt", status) SELECT 'test-source', id, 'Каталог', 'https://catalog.example/supplier', now(), 'SUCCESS' FROM "${schema}"."Supplier" WHERE name = $1`, ['Ягодный Контур']);
  await client.query(`INSERT INTO "${schema}"."SupplierFieldObservation" (id, "supplierId", "sourceId", "offerId", field, availability, "observedAt", note) SELECT 'test-observation', s.id, 'test-source', o.id, 'PRICE', 'PAYWALLED', '2026-12-01T12:00:00Z', 'Доступ за плату' FROM "${schema}"."Supplier" s JOIN "${schema}"."ProductOffer" o ON o."supplierId" = s.id WHERE s.name = $1`, ['Ягодный Контур']);
  await client.query(`INSERT INTO "${schema}"."SupplierFieldObservation" (id, "supplierId", "sourceId", field, availability, "observedValue") SELECT 'test-value', id, 'test-source', 'WEBSITE', 'AVAILABLE', $2::jsonb FROM "${schema}"."Supplier" WHERE name = $1`, ['Ягодный Контур', JSON.stringify('https://supplier.test')]);
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  server = spawn('node', ['dist/main.js'], { env: { ...env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`API exited: ${server.exitCode}`);
    try { if ((await fetch(`${base}/regions`)).ok) return; } catch {}
    await delay(100);
  }
  throw new Error('API did not start');
});

after(async () => {
  if (server && server.exitCode === null) { server.kill('SIGTERM'); await new Promise(resolve => server.once('exit', resolve)); }
  if (client) { await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await client.end(); }
});

async function get(path) { const response = await fetch(base + path); return { status: response.status, body: await response.json() }; }

test('справочники и фильтры по товару и доставке', async () => {
  const categories = await get('/categories');
  const regions = await get('/regions');
  assert.equal(categories.status, 200);
  const moscow = regions.body.items.find(item => item.name === 'Москва').id;
  const frozen = await get('/suppliers?category=frozen');
  assert.ok(frozen.body.items.some(item => item.name === 'Ягодный Контур'));
  const region = await get(`/suppliers?regionId=${moscow}`);
  assert.ok(region.body.items.some(item => item.name === 'Ягодный Контур'));
  const both = await get(`/suppliers?category=frozen&regionId=${moscow}`);
  assert.deepEqual(both.body.items.map(item => item.name), ['Ягодный Контур']);
  assert.equal(both.body.items[0].matchingOffers[0].category.slug, 'frozen');
  assert.deepEqual(both.body.items[0].supplierCategories.map(c => c.slug).sort(), ['dairy', 'frozen']);
  assert.deepEqual(both.body.items[0].certificates, { status: 'DECLARED', count: 1 });
  assert.equal(both.body.items[0].website, 'https://supplier.test');
  assert.deepEqual(both.body.items[0].contacts, [{ type: 'PHONE', value: '+70000000000', label: 'Отдел продаж', isPrimary: true }]);
  const source = both.body.items[0].sources.find(item => item.id === 'test-source');
  assert.equal(source.url, 'https://catalog.example/supplier');
  const priceObservation = source.observations.find(item => item.field === 'PRICE');
  assert.equal(priceObservation.availability, 'PAYWALLED');
  assert.equal(priceObservation.offerId, both.body.items[0].matchingOffers[0].id);
  assert.equal(priceObservation.observedAt, '2026-12-01T12:00:00.000Z');
  assert.equal(priceObservation.observedValue, null);
  assert.equal(source.observations.find(item => item.field === 'WEBSITE').observedValue, 'https://supplier.test');
  assert.equal(both.body.items[0].source.name, 'Демонстрационный набор MVP');
  assert.equal(both.body.items[0].sources.length, 2);
  const dairy = await get('/suppliers?category=dairy');
  assert.ok(!dairy.body.items.some(item => item.name === 'Ягодный Контур'));
});

test('отсутствующие документы и контакты не подменяются демо-заглушкой', async () => {
  const result = await get('/suppliers?category=beverages');
  assert.equal(result.status, 200);
  const supplier = result.body.items.find(item => item.name === 'Напитки Регионов');
  assert.deepEqual(supplier.certificates, { status: 'UNVERIFIED', count: 0 });
  assert.equal(supplier.website, null);
  assert.deepEqual(supplier.contacts, []);
});

test('пустая выдача, неизвестные значения, пагинация и ошибки', async () => {
  for (const query of ['category=unknown', 'regionId=unknown', 'category=dairy&regionId=unknown']) {
    const result = await get(`/suppliers?${query}`);
    assert.equal(result.status, 200);
    assert.equal(result.body.pagination.total, 0);
    assert.deepEqual(result.body.items, []);
  }
  const first = await get('/suppliers?limit=2&page=1');
  const second = await get('/suppliers?limit=2&page=2');
  assert.equal(first.body.items.length, 2);
  assert.equal(first.body.pagination.total, 18);
  assert.notEqual(first.body.items[0].id, second.body.items[0].id);
  const beyond = await get('/suppliers?page=999');
  assert.deepEqual(beyond.body.items, []);
  for (const query of ['page=0', 'page=abc', 'limit=101', 'limit=-1', 'category=', 'extra=x', 'page=1&page=2']) {
    const result = await get(`/suppliers?${query}`);
    assert.equal(result.status, 400, query);
    assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  }
});

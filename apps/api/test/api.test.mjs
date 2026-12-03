import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { Client } from 'pg';
import 'dotenv/config';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const schema = `test_${randomUUID().replaceAll('-', '')}`;
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set('schema', schema);
const env = { ...process.env, DATABASE_URL: databaseUrl.toString(), PORT: '0', ENABLE_LOCAL_REVIEW: 'true' };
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

test('импорт реальной выборки, повторный запуск, обновление и ошибочные записи', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-import-'));
  const path = join(dir, 'catalog.json');
  const catalog = JSON.parse(readFileSync('test/fixtures/russia-expo-sample.json', 'utf8'));
  catalog.companies.push({ brand: 'Неизвестная категория', category: 'Food & beverages', product_ru: 'Пищевые товары', page: 'https://russiaexpo.org/en/c/unknown' });
  catalog.companies.push({ brand: 'Без ссылки', category: 'Food & beverages', product_ru: 'Рыба' });
  const run = () => spawnSync('npx', ['tsx', 'src/import/russia-expo-cli.ts', '--file', path, '--limit', '30'], { env, encoding: 'utf8' });
  try {
    writeFileSync(path, JSON.stringify(catalog));
    const first = run();
    assert.equal(first.status, 2, first.stderr);
    const report = JSON.parse(first.stdout);
    assert.deepEqual([report.created, report.updated, report.skipped], [5, 0, 2]);
    const seafood = await get('/suppliers?category=seafood');
    const supplier = seafood.body.items.find(s => s.name === '5 Морей');
    assert.ok(supplier);
    assert.equal(supplier.city, null);
    assert.equal(supplier.type, 'UNKNOWN');
    assert.deepEqual(supplier.deliveryRegions, []);
    assert.equal(supplier.website, 'https://5morey.ru/');
    assert.equal(supplier.sources[0].observations.find(o => o.field === 'DELIVERY_REGIONS').availability, 'UNKNOWN');
    const regions = await get('/regions');
    const moscow = regions.body.items.find(r => r.name === 'Москва').id;
    const filtered = await get(`/suppliers?category=seafood&regionId=${moscow}`);
    assert.ok(!filtered.body.items.some(s => s.name === '5 Морей'));
    catalog.companies[0].product_ru = 'Рыбная продукция обновлена';
    writeFileSync(path, JSON.stringify(catalog));
    const second = run();
    assert.equal(second.status, 2, second.stderr);
    const updated = JSON.parse(second.stdout);
    assert.deepEqual([updated.created, updated.updated, updated.skipped], [0, 5, 2]);
    const again = await get('/suppliers?category=seafood');
    assert.equal(again.body.items.filter(s => s.name === '5 Морей').length, 1);
    assert.equal(again.body.items.find(s => s.name === '5 Морей').matchingOffers[0].name, 'Рыбная продукция обновлена');
    const bad = spawnSync('npx', ['tsx', 'src/import/russia-expo-cli.ts', '--file', path, '--limit', '0'], { env, encoding: 'utf8' });
    assert.equal(bad.status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('неоднозначные записи сохраняются для проверки, устаревший сайт не выдаётся за контакт', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-review-'));
  const path = join(dir, 'catalog.json');
  const snapshot = JSON.parse(readFileSync('prisma/russia-expo-sample.json', 'utf8'));
  const companies = snapshot.companies.filter(c => ['Alta Roma', 'Atria', 'DV Trading'].includes(c.brand));
  const dv = companies.find(c => c.brand === 'DV Trading');
  dv.product_ru = 'Шоколад'; dv.product_en = 'Chocolate';
  const run = () => spawnSync('npx', ['tsx', 'src/import/russia-expo-cli.ts', '--file', path], { env, encoding: 'utf8' });
  try {
    writeFileSync(path, JSON.stringify({ companies }));
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const meat = await get('/suppliers?category=meat-poultry');
    const atria = meat.body.items.find(s => s.name === 'Atria');
    assert.equal(atria.website, null);
    const observation = atria.sources[0].observations.find(o => o.field === 'WEBSITE');
    assert.equal(observation.observedValue, 'https://atria.com/');
    assert.match(observation.note, /продала/);
    const drinks = await get('/suppliers?category=beverages');
    assert.ok(drinks.body.items.some(s => s.name === 'Alta Roma'));
    dv.product_ru = 'Маргарины, спецжиры, какао-продукты, шоколад'; dv.product_en = 'Margarines, specialty fats, cocoa products, chocolate';
    writeFileSync(path, JSON.stringify({ companies }));
    const second = run();
    assert.equal(second.status, 2, second.stderr);
    assert.equal(JSON.parse(second.stdout).review, 1);
    const sweets = await get('/suppliers?category=confectionery');
    assert.ok(!sweets.body.items.some(s => s.name === 'DV Trading'));
    const all = await get('/suppliers?limit=100');
    const kept = all.body.items.find(s => s.name === 'DV Trading');
    assert.ok(kept);
    assert.equal(kept.matchingOffers[0].category, null);
    const stored = await client.query(`SELECT reason, "rawData" FROM "${schema}"."ImportReview" WHERE "sourceUrl" = $1`, [dv.page]);
    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].rawData.brand, 'DV Trading');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ручные решения сохраняются при повторном импорте и не заменяются новой классификацией', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-decisions-'));
  const path = join(dir, 'catalog.json');
  const companies = ['approve', 'reject'].map(name => ({ brand: `Review ${name}`, category: 'Food & beverages', product_ru: 'Маргарины и шоколад', page: `https://russiaexpo.org/en/c/review-${name}` }));
  const run = () => spawnSync('npx', ['tsx', 'src/import/russia-expo-cli.ts', '--file', path], { env, encoding: 'utf8' });
  const decide = (id, body) => fetch(`${base}/reviews/${id}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    writeFileSync(path, JSON.stringify({ companies }));
    assert.equal(run().status, 2);
    const queue = await get('/reviews');
    const approved = queue.body.items.find(i => i.rawData.brand === 'Review approve');
    const rejected = queue.body.items.find(i => i.rawData.brand === 'Review reject');
    assert.ok(approved && rejected);
    assert.equal((await decide(approved.id, { decision: 'approve', category: 'invalid' })).status, 400);
    assert.equal((await decide(approved.id, { decision: 'approve', category: 'confectionery' })).status, 201);
    assert.equal((await decide(rejected.id, { decision: 'reject' })).status, 201);
    assert.equal((await decide(rejected.id, { decision: 'reject' })).status, 409);
    companies[0].product_ru = 'Рыба'; companies[1].product_ru = 'Рыба';
    writeFileSync(path, JSON.stringify({ companies }));
    assert.equal(run().status, 0);
    const sweets = await get('/suppliers?category=confectionery');
    assert.ok(sweets.body.items.some(item => item.name === 'Review approve'));
    const fish = await get('/suppliers?category=seafood');
    assert.ok(!fish.body.items.some(item => item.name.startsWith('Review ')));
    const after = await get('/reviews');
    assert.ok(!after.body.items.some(item => item.id === approved.id || item.id === rejected.id));
    const stored = await client.query(`SELECT status FROM "${schema}"."ImportReview" WHERE id = ANY($1::text[]) ORDER BY status`, [[approved.id, rejected.id]]);
    assert.deepEqual(stored.rows.map(row => row.status), ['APPROVED', 'REJECTED']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CSV: предпросмотр, создание, повторный импорт и конфликты без изменения существующих карточек', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-csv-'));
  const path = join(dir, 'suppliers.csv');
  const sample = readFileSync('prisma/suppliers-template.csv', 'utf8');
  const run = (apply = false) => spawnSync('node', ['--import', 'tsx', 'src/import/csv-import-cli.ts', '--file', path, ...(apply ? ['--apply'] : [])], { env, encoding: 'utf8' });
  const report = result => { assert.ok([0, 2].includes(result.status), result.stderr); return JSON.parse(result.stdout); };
  try {
    writeFileSync(path, sample);
    assert.equal(report(run()).results[0].status, 'ready');
    assert.equal((await client.query(`SELECT count(*)::int AS n FROM "${schema}"."CsvImportRecord"`)).rows[0].n, 0);
    assert.equal(report(run(true)).results[0].status, 'created');
    const result = await get('/suppliers?category=grain-flour');
    const imported = result.body.items.find(s => s.name === 'Демо Поставщик');
    assert.ok(imported);
    assert.equal(imported.matchingOffers[0].priceFrom, '45.50');
    assert.deepEqual(imported.deliveryRegions.map(r => r.name).sort(), ['Москва', 'Московская область'].sort());
    assert.equal(imported.contacts.length, 2);
    assert.equal(report(run(true)).results[0].status, 'unchanged');
    writeFileSync(path, sample.replace('45.50', '55.50'));
    assert.equal(report(run(true)).results[0].status, 'conflict');
    const current = await get('/suppliers?category=grain-flour');
    assert.equal(current.body.items.find(s => s.name === 'Демо Поставщик').matchingOffers[0].priceFrom, '45.50');
    writeFileSync(path, sample.replace('demo-001', 'demo-002'));
    assert.match(report(run()).results[0].reason, /ИНН/);
    writeFileSync(path, sample.replace('demo-001', 'demo-003').replace('1234567890', '9876543210').replace('Московская область', 'Неизвестная область'));
    assert.match(report(run()).results[0].reason, /регионы/);
    const [head, line] = sample.trimEnd().split('\n');
    writeFileSync(path, `${head}\n${line}\n${line}\n`);
    assert.deepEqual(report(run(true)).results.map(row => row.status), ['conflict', 'conflict']);
    const invalid = sample.replace('demo-001', 'demo-004').replace('1234567890', '9876543210').replace('sales@supplier.com', 'wrong');
    writeFileSync(path, invalid);
    assert.equal(report(run(true)).results[0].status, 'invalid');
    assert.equal((await client.query(`SELECT count(*)::int AS n FROM "${schema}"."CsvImportRecord"`)).rows[0].n, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

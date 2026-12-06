import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { Client } from 'pg';
import 'dotenv/config';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { columns, parseSupplierCsv } from '../src/import/csv-validate.ts';

const schema = `test_${randomUUID().replaceAll('-', '')}`;
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set('schema', schema);
const env = {
  ...process.env,
  DATABASE_URL: databaseUrl.toString(),
  PORT: '0',
  ADMIN_PASSWORD: '0123456789abcdef',
  APP_ORIGIN: 'http://localhost:5173',
  AUTH_COOKIE_SECURE: 'false',
  CORS_ALLOWED_ORIGINS: 'https://frontend.example',
};
let server, client, base;
const rawFetch = globalThis.fetch;
let authCookie, csrfToken;

before(async () => {
  const push = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { env, encoding: 'utf8' });
  assert.equal(push.status, 0, push.stderr || push.stdout);
  const seed = spawnSync('npx', ['prisma', 'db', 'seed'], { env, encoding: 'utf8' });
  assert.equal(seed.status, 0, seed.stderr || seed.stdout);
  client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  // Create a category mismatch: this supplier has a dairy category but only a frozen offer.
  await client.query(
    `INSERT INTO "${schema}"."SupplierCategory" ("supplierId", "categoryId") SELECT s.id, c.id FROM "${schema}"."Supplier" s, "${schema}"."Category" c WHERE s.name = $1 AND c.slug = $2`,
    ['Ягодный Контур', 'dairy'],
  );
  await client.query(`UPDATE "${schema}"."Supplier" SET website = $1 WHERE name = $2`, [
    'https://supplier.test',
    'Ягодный Контур',
  ]);
  await client.query(
    `INSERT INTO "${schema}"."Contact" (id, "supplierId", type, value, label, "isPrimary") SELECT $1, id, 'PHONE', $2, $3, true FROM "${schema}"."Supplier" WHERE name = $4`,
    ['test-phone', '+70000000000', 'Отдел продаж', 'Ягодный Контур'],
  );
  await client.query(
    `INSERT INTO "${schema}"."SourceRecord" (id, "supplierId", "sourceName", "sourceUrl", "collectedAt", status) SELECT 'test-source', id, 'Каталог', 'https://catalog.example/supplier', now(), 'SUCCESS' FROM "${schema}"."Supplier" WHERE name = $1`,
    ['Ягодный Контур'],
  );
  await client.query(
    `INSERT INTO "${schema}"."SupplierFieldObservation" (id, "supplierId", "sourceId", "offerId", field, availability, "observedAt", note) SELECT 'test-observation', s.id, 'test-source', o.id, 'PRICE', 'PAYWALLED', '2026-12-01T12:00:00Z', 'Доступ за плату' FROM "${schema}"."Supplier" s JOIN "${schema}"."ProductOffer" o ON o."supplierId" = s.id WHERE s.name = $1`,
    ['Ягодный Контур'],
  );
  await client.query(
    `INSERT INTO "${schema}"."SupplierFieldObservation" (id, "supplierId", "sourceId", field, availability, "observedValue") SELECT 'test-value', id, 'test-source', 'WEBSITE', 'AVAILABLE', $2::jsonb FROM "${schema}"."Supplier" WHERE name = $1`,
    ['Ягодный Контур', JSON.stringify('https://supplier.test')],
  );
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  server = spawn('node', ['dist/main.js'], {
    env: { ...env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`API exited: ${server.exitCode}`);
    try {
      if ((await rawFetch(`${base}/regions`)).ok) break;
    } catch {}
    await delay(100);
  }
  const login = await rawFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  authCookie = login.headers.get('set-cookie').split(';')[0];
  const session = await rawFetch(`${base}/auth/session`, { headers: { Cookie: authCookie } });
  csrfToken = (await session.json()).csrfToken;
  globalThis.fetch = (url, init = {}) => {
    if (typeof url !== 'string' || !url.startsWith(base)) return rawFetch(url, init);
    const headers = new Headers(init.headers);
    headers.set('Cookie', authCookie);
    headers.set('X-CSRF-Token', csrfToken);
    return rawFetch(url, { ...init, headers });
  };
});

after(async () => {
  globalThis.fetch = rawFetch;
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await new Promise((resolve) => server.once('exit', resolve));
  }
  if (client) {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});

async function get(path) {
  const response = await fetch(base + path);
  return { status: response.status, body: await response.json() };
}

test('совместное размещение интерфейса и API сохраняет маршруты и защищённые ответы', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-render-'));
  const apiDir = join(dir, 'api');
  const webDir = join(dir, 'web', 'dist');
  mkdirSync(apiDir, { recursive: true });
  mkdirSync(join(webDir, 'assets'), { recursive: true });
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Goulash fixture</title>');
  writeFileSync(join(webDir, 'assets', 'test.js'), 'fixture');
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const instance = spawn('node', [resolve('dist/main.js')], {
    cwd: apiDir,
    env: { ...env, SERVE_WEB: 'true', PORT: String(port) },
    stdio: 'ignore',
  });
  const origin = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (instance.exitCode !== null) throw new Error('Тестовый сервер завершился');
      try {
        if ((await rawFetch(`${origin}/api/categories`)).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(100);
    }
    assert.equal(ready, true);
    for (const path of ['/', '/import', '/review', '/hidden']) {
      const response = await rawFetch(`${origin}${path}`);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Goulash fixture/);
    }
    assert.equal(await (await rawFetch(`${origin}/assets/test.js`)).text(), 'fixture');
    assert.equal((await rawFetch(`${origin}/assets/missing.js`)).status, 404);
    assert.equal((await rawFetch(`${origin}/api/not-found`)).status, 404);
    assert.equal((await rawFetch(`${origin}/api/auth/session`)).status, 401);
    assert.ok(Array.isArray((await (await rawFetch(`${origin}/api/categories`)).json()).items));
  } finally {
    if (instance.exitCode === null) {
      instance.kill('SIGTERM');
      await new Promise((resolve) => instance.once('exit', resolve));
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('пароль из 15 символов отклоняется при запуске', () => {
  const result = spawnSync('node', ['dist/main.js'], {
    env: { ...env, ADMIN_PASSWORD: '0123456789abcde' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /не менее 16 символов/);
});

test('служебные API защищены сессией и CSRF, выход закрывает доступ', async () => {
  for (const path of ['/reviews', '/csv-reviews', '/csv/template', '/russia-expo/job'])
    assert.equal((await rawFetch(base + path)).status, 401);
  assert.equal((await rawFetch(`${base}/regions`)).status, 200);
  const badOrigin = await rawFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.example' },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  assert.equal(badOrigin.status, 403);
  const badPassword = await rawFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'wrong' }),
  });
  assert.equal(badPassword.status, 401);
  const login = await rawFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookieHeader = login.headers.get('set-cookie');
  assert.match(cookieHeader, /HttpOnly/);
  assert.match(cookieHeader, /SameSite=Strict/);
  const cookie = cookieHeader.split(';')[0];
  const session = await rawFetch(`${base}/auth/session`, { headers: { Cookie: cookie } });
  const csrf = (await session.json()).csrfToken;
  const noCsrf = await rawFetch(`${base}/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert.equal(noCsrf.status, 403);
  const noCsrfDecision = await rawFetch(`${base}/reviews/example/decision`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'reject' }),
  });
  assert.equal(noCsrfDecision.status, 403);
  const logout = await rawFetch(`${base}/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie, 'X-CSRF-Token': csrf },
  });
  assert.equal(logout.status, 200);
  assert.equal(
    (await rawFetch(`${base}/auth/session`, { headers: { Cookie: cookie } })).status,
    401,
  );
  const expiring = await rawFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  const expiredCookie = expiring.headers.get('set-cookie').split(';')[0];
  const tokenHash = createHash('sha256').update(expiredCookie.split('=')[1]).digest('hex');
  await client.query(
    `UPDATE "${schema}"."AdminSession" SET "expiresAt" = now() - interval '1 second' WHERE "tokenHash" = $1`,
    [tokenHash],
  );
  assert.equal(
    (await rawFetch(`${base}/auth/session`, { headers: { Cookie: expiredCookie } })).status,
    401,
  );
});

test('после нескольких неверных паролей вход временно ограничен', async () => {
  for (let i = 0; i < 5; i++) {
    const response = await rawFetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(response.status, 401);
  }
  const blocked = await rawFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
});

test('очереди загружаются порциями без потерь после удаления карточки', async () => {
  const prefix = `bulk-${randomUUID()}-`;
  try {
    await client.query(
      `INSERT INTO "${schema}"."ImportReview" (id, "sourceName", "sourceUrl", reason, "rawData", "observedAt") SELECT $1 || lpad(n::text, 3, '0'), 'test-pagination', 'https://example.test/' || n, 'test', '{}'::jsonb, '2024-01-01'::timestamp FROM generate_series(1, 23) n`,
      [prefix],
    );
    await client.query(
      `INSERT INTO "${schema}"."CsvReview" (id, "sourceName", "externalId", "contentHash", "sourceUrl", reason, "rawData", "observedAt") SELECT $1 || lpad(n::text, 3, '0'), 'test-pagination', n::text, 'hash', 'https://example.test/' || n, 'test', '{}'::jsonb, '2024-01-01'::timestamp FROM generate_series(1, 23) n`,
      [prefix],
    );
    for (const [endpoint, table] of [
      ['reviews', 'ImportReview'],
      ['csv-reviews', 'CsvReview'],
    ]) {
      let cursor = null,
        seen = [],
        count = 0;
      do {
        const response = await get(
          `/${endpoint}?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        );
        assert.equal(response.status, 200);
        assert.ok(response.body.items.length <= 10);
        seen.push(...response.body.items.map((item) => item.id));
        cursor = response.body.nextCursor;
        count++;
        if (count === 1) {
          assert.ok(cursor);
          await client.query(`DELETE FROM "${schema}"."${table}" WHERE id = $1`, [
            seen[seen.length - 1],
          ]);
        }
        assert.ok(count < 20);
      } while (cursor);
      assert.equal(seen.filter((id) => id.startsWith(prefix)).length, 23);
      assert.equal(new Set(seen).size, seen.length);
      for (const query of ['limit=0', 'limit=51', 'cursor=not-valid', 'unknown=1'])
        assert.equal((await get(`/${endpoint}?${query}`)).status, 400);
    }
  } finally {
    await client.query(`DELETE FROM "${schema}"."ImportReview" WHERE id LIKE $1`, [`${prefix}%`]);
    await client.query(`DELETE FROM "${schema}"."CsvReview" WHERE id LIKE $1`, [`${prefix}%`]);
  }
});

test('CORS разрешает только настроенный адрес интерфейса', async () => {
  const allowed = await fetch(`${base}/categories`, {
    headers: { Origin: 'https://frontend.example' },
  });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://frontend.example');
  const denied = await fetch(`${base}/categories`, {
    headers: { Origin: 'https://other.example' },
  });
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});

test('CSV выгружает все страницы с фильтрами в формате импорта и защищает значения для таблиц', async () => {
  const regions = await get('/regions');
  const moscow = regions.body.items.find((r) => r.name === 'Москва').id;
  const supplier = 'Ягодный Контур';
  await client.query(`UPDATE "${schema}"."Supplier" SET name = $1 WHERE name = $2`, [
    '=Тестовая формула',
    supplier,
  ]);
  try {
    const response = await fetch(`${base}/suppliers/export.csv?category=frozen&regionId=${moscow}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/csv/);
    const csv = await response.text();
    assert.match(csv, /'=Тестовая формула/);
    const parsed = parseSupplierCsv(csv);
    assert.equal(parsed.invalid, 0);
    assert.ok(
      parsed.rows.some(
        (r) => r.data.supplier_name === '=Тестовая формула' && r.data.category_slug === 'frozen',
      ),
    );
    const item = parsed.rows.find((r) => r.data.supplier_name === '=Тестовая формула').data;
    assert.equal(item.phone, '+70000000000');
    assert.deepEqual(Object.keys(item), [...columns]);
    assert.ok(parsed.rows.every((r) => r.data.delivery_regions.split('|').includes('Москва')));
    const all = await fetch(`${base}/suppliers/export.csv`);
    assert.equal(all.status, 200);
    assert.ok(parseSupplierCsv(await all.text()).total > 6);
    assert.equal((await get('/suppliers/export.csv?category=unknown')).status, 422);
    assert.equal((await get('/suppliers/export.csv?page=2')).status, 400);
  } finally {
    await client.query(`UPDATE "${schema}"."Supplier" SET name = $1 WHERE name = $2`, [
      supplier,
      '=Тестовая формула',
    ]);
  }
});

test('справочники и фильтры по товару и доставке', async () => {
  const categories = await get('/categories');
  const regions = await get('/regions');
  assert.equal(categories.status, 200);
  const moscow = regions.body.items.find((item) => item.name === 'Москва').id;
  const frozen = await get('/suppliers?category=frozen');
  assert.ok(frozen.body.items.some((item) => item.name === 'Ягодный Контур'));
  const region = await get(`/suppliers?regionId=${moscow}`);
  assert.ok(region.body.items.some((item) => item.name === 'Ягодный Контур'));
  const both = await get(`/suppliers?category=frozen&regionId=${moscow}`);
  assert.deepEqual(
    both.body.items.map((item) => item.name),
    ['Ягодный Контур'],
  );
  assert.equal(both.body.items[0].matchingOffers[0].category.slug, 'frozen');
  assert.deepEqual(both.body.items[0].supplierCategories.map((c) => c.slug).sort(), [
    'dairy',
    'frozen',
  ]);
  assert.deepEqual(both.body.items[0].certificates, { status: 'DECLARED', count: 1 });
  assert.equal(both.body.items[0].website, 'https://supplier.test');
  assert.deepEqual(both.body.items[0].contacts, [
    { type: 'PHONE', value: '+70000000000', label: 'Отдел продаж', isPrimary: true },
  ]);
  const source = both.body.items[0].sources.find((item) => item.id === 'test-source');
  assert.equal(source.url, 'https://catalog.example/supplier');
  const priceObservation = source.observations.find((item) => item.field === 'PRICE');
  assert.equal(priceObservation.availability, 'PAYWALLED');
  assert.equal(priceObservation.offerId, both.body.items[0].matchingOffers[0].id);
  assert.equal(priceObservation.observedAt, '2026-12-01T12:00:00.000Z');
  assert.equal(priceObservation.observedValue, null);
  assert.equal(
    source.observations.find((item) => item.field === 'WEBSITE').observedValue,
    'https://supplier.test',
  );
  assert.equal(both.body.items[0].source.name, 'Демонстрационный набор MVP');
  assert.equal(both.body.items[0].sources.length, 2);
  const dairy = await get('/suppliers?category=dairy');
  assert.ok(!dairy.body.items.some((item) => item.name === 'Ягодный Контур'));
});

test('отсутствующие документы и контакты не подменяются демо-заглушкой', async () => {
  const result = await get('/suppliers?category=beverages');
  assert.equal(result.status, 200);
  const supplier = result.body.items.find((item) => item.name === 'Напитки Регионов');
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
  for (const query of [
    'page=0',
    'page=abc',
    'limit=101',
    'limit=-1',
    'category=',
    'extra=x',
    'page=1&page=2',
  ]) {
    const result = await get(`/suppliers?${query}`);
    assert.equal(result.status, 400, query);
    assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  }
});

test('фильтры наличия данных, сочетания, пагинация и CSV', async () => {
  const table = `"${schema}"`;
  const ids = ['filter-full', 'filter-other-price', 'filter-demo', 'filter-demo-real'];
  try {
    for (const [id, sourceName, sourceUrl] of [
      [ids[0], 'Реальный источник', 'https://source.test/full'],
      [ids[1], 'Реальный источник', 'https://source.test/other'],
      [ids[2], 'Тест проверки CSV', 'https://example.com/supplier'],
      [ids[3], 'Тест проверки CSV', 'https://example.com/supplier'],
    ])
      await client.query(
        `INSERT INTO ${table}."Supplier" (id, name, type, "sourceName", "sourceUrl", "sourceCollectedAt", "updatedAt") VALUES ($1, $1, 'UNKNOWN', $2, $3, now(), now())`,
        [id, sourceName, sourceUrl],
      );
    await client.query(
      `UPDATE ${table}."Supplier" SET "deliveryTerms" = 'По договорённости' WHERE id = $1`,
      [ids[0]],
    );
    await client.query(
      `INSERT INTO ${table}."Contact" (id, "supplierId", type, value) VALUES ('filter-phone', $1, 'PHONE', '+70000000001'), ('filter-fake-phone', $2, 'PHONE', '+79991234567'), ('filter-real-email', $3, 'EMAIL', 'real@source.test')`,
      [ids[0], ids[2], ids[3]],
    );
    await client.query(
      `INSERT INTO ${table}."Certificate" (id, "supplierId", type) VALUES ('filter-cert', $1, 'Декларация')`,
      [ids[0]],
    );
    await client.query(
      `INSERT INTO ${table}."ProductOffer" (id, "supplierId", "categoryId", name, "priceFrom") SELECT v.id, v.supplier, c.id, v.id, v.price FROM (VALUES ('filter-offer-1', $1::text, 'frozen', 42::numeric), ('filter-offer-2', $2::text, 'frozen', NULL::numeric), ('filter-offer-3', $2::text, 'dairy', 12::numeric)) AS v(id, supplier, slug, price) JOIN ${table}."Category" c ON c.slug = v.slug`,
      [ids[0], ids[1]],
    );
    const contacts = await get('/suppliers?hasContacts=true&limit=100');
    const contactIds = contacts.body.items.map((item) => item.id);
    assert.ok(contactIds.includes(ids[0]));
    assert.ok(!contactIds.includes(ids[2]));
    assert.ok(contactIds.includes(ids[3]));
    const price = await get('/suppliers?category=frozen&hasPrice=true&limit=100');
    assert.ok(price.body.items.some((item) => item.id === ids[0]));
    assert.ok(!price.body.items.some((item) => item.id === ids[1]));
    const combined =
      'category=frozen&hasContacts=true&hasPrice=true&hasDelivery=true&hasDocuments=true';
    const result = await get(`/suppliers?${combined}&limit=100`);
    assert.equal(result.status, 200);
    assert.ok(result.body.items.some((item) => item.id === ids[0]));
    const first = await get(`/suppliers?${combined}&limit=1&page=1`);
    assert.equal(first.body.pagination.total, result.body.pagination.total);
    const response = await fetch(`${base}/suppliers/export.csv?${combined}`);
    assert.equal(response.status, 200);
    const rows = parseSupplierCsv(await response.text()).rows;
    assert.ok(rows.some((row) => row.data.supplier_name === ids[0]));
    assert.deepEqual(
      new Set(rows.map((row) => row.data.supplier_name)),
      new Set(result.body.items.map((item) => item.name)),
    );
    for (const invalid of [
      'hasContacts=1',
      'hasPrice=TRUE',
      'hasDelivery=',
      'hasDocuments=true&hasDocuments=false',
    ]) {
      const bad = await get(`/suppliers?${invalid}`);
      assert.equal(bad.status, 400, invalid);
      assert.equal(bad.body.error.code, 'VALIDATION_ERROR');
    }
    assert.equal(
      (await get('/suppliers?hasPrice=false')).body.pagination.total,
      (await get('/suppliers')).body.pagination.total,
    );
  } finally {
    await client.query(`DELETE FROM ${table}."Supplier" WHERE id = ANY($1::text[])`, [ids]);
  }
});

test('скрытие поставщика защищено, обратимо и учитывается в поиске и CSV', async () => {
  const initial = await get('/suppliers?category=frozen&limit=100');
  const supplier = initial.body.items.find((item) => item.name === 'Ягодный Контур');
  const path = `/supplier-management/${supplier.id}/visibility`;
  const url = `${base}${path}`;
  assert.equal((await rawFetch(`${base}/supplier-management/hidden`)).status, 401);
  assert.equal(
    (
      await rawFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: true }),
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await rawFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: authCookie },
        body: JSON.stringify({ hidden: true }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: 'true' }),
      })
    ).status,
    400,
  );
  try {
    assert.equal(
      (
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hidden: true }),
        })
      ).status,
      201,
    );
    assert.ok(
      !(await get('/suppliers?category=frozen&limit=100')).body.items.some(
        (item) => item.id === supplier.id,
      ),
    );
    const hidden = await get('/supplier-management/hidden?limit=1');
    assert.equal(hidden.body.pagination.total, 1);
    assert.equal(hidden.body.items[0].id, supplier.id);
    const csv = await fetch(`${base}/suppliers/export.csv?category=frozen`);
    if (csv.status === 200)
      assert.ok(
        !parseSupplierCsv(await csv.text()).rows.some(
          (row) => row.data.supplier_name === supplier.name,
        ),
      );
    else assert.equal(csv.status, 422);
    const saved = await client.query(
      `SELECT "isActive", "hiddenAt" FROM "${schema}"."Supplier" WHERE id = $1`,
      [supplier.id],
    );
    assert.equal(saved.rows[0].isActive, true);
    assert.ok(saved.rows[0].hiddenAt);
  } finally {
    assert.equal(
      (
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hidden: false }),
        })
      ).status,
      201,
    );
  }
  assert.ok(
    (await get('/suppliers?category=frozen&limit=100')).body.items.some(
      (item) => item.id === supplier.id,
    ),
  );
  assert.equal((await get('/supplier-management/hidden')).body.pagination.total, 0);
  assert.equal(
    (
      await fetch(`${base}/supplier-management/unknown/visibility`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: false }),
      })
    ).status,
    404,
  );
});

test('импорт реальной выборки, повторный запуск, обновление и ошибочные записи', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-import-'));
  const path = join(dir, 'catalog.json');
  const catalog = JSON.parse(readFileSync('test/fixtures/russia-expo-sample.json', 'utf8'));
  catalog.companies.push({
    brand: 'Неизвестная категория',
    category: 'Food & beverages',
    product_ru: 'Пищевые товары',
    page: 'https://russiaexpo.org/en/c/unknown',
  });
  catalog.companies.push({ brand: 'Без ссылки', category: 'Food & beverages', product_ru: 'Рыба' });
  const run = () =>
    spawnSync('npx', ['tsx', 'src/import/russia-expo-cli.ts', '--file', path, '--limit', '30'], {
      env,
      encoding: 'utf8',
    });
  try {
    writeFileSync(path, JSON.stringify(catalog));
    const first = run();
    assert.equal(first.status, 2, first.stderr);
    const report = JSON.parse(first.stdout);
    assert.deepEqual([report.created, report.updated, report.skipped], [5, 0, 2]);
    const seafood = await get('/suppliers?category=seafood');
    const supplier = seafood.body.items.find((s) => s.name === '5 Морей');
    assert.ok(supplier);
    assert.equal(supplier.city, null);
    assert.equal(supplier.type, 'UNKNOWN');
    assert.deepEqual(supplier.deliveryRegions, []);
    assert.equal(supplier.website, 'https://5morey.ru/');
    assert.equal(
      supplier.sources[0].observations.find((o) => o.field === 'DELIVERY_REGIONS').availability,
      'UNKNOWN',
    );
    const regions = await get('/regions');
    const moscow = regions.body.items.find((r) => r.name === 'Москва').id;
    const filtered = await get(`/suppliers?category=seafood&regionId=${moscow}`);
    assert.ok(!filtered.body.items.some((s) => s.name === '5 Морей'));
    catalog.companies[0].product_ru = 'Рыбная продукция обновлена';
    writeFileSync(path, JSON.stringify(catalog));
    const second = run();
    assert.equal(second.status, 2, second.stderr);
    const updated = JSON.parse(second.stdout);
    assert.deepEqual([updated.created, updated.updated, updated.skipped], [0, 5, 2]);
    const again = await get('/suppliers?category=seafood');
    assert.equal(again.body.items.filter((s) => s.name === '5 Морей').length, 1);
    assert.equal(
      again.body.items.find((s) => s.name === '5 Морей').matchingOffers[0].name,
      'Рыбная продукция обновлена',
    );
    const bad = spawnSync(
      'npx',
      ['tsx', 'src/import/russia-expo-cli.ts', '--file', path, '--limit', '0'],
      { env, encoding: 'utf8' },
    );
    assert.equal(bad.status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('неоднозначные записи сохраняются для проверки, устаревший сайт не выдаётся за контакт', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-review-'));
  const path = join(dir, 'catalog.json');
  const snapshot = JSON.parse(readFileSync('prisma/russia-expo-sample.json', 'utf8'));
  const companies = snapshot.companies.filter((c) =>
    ['Alta Roma', 'Atria', 'DV Trading'].includes(c.brand),
  );
  const dv = companies.find((c) => c.brand === 'DV Trading');
  dv.product_ru = 'Шоколад';
  dv.product_en = 'Chocolate';
  const run = () =>
    spawnSync('npx', ['tsx', 'src/import/russia-expo-cli.ts', '--file', path], {
      env,
      encoding: 'utf8',
    });
  try {
    writeFileSync(path, JSON.stringify({ companies }));
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const meat = await get('/suppliers?category=meat-poultry');
    const atria = meat.body.items.find((s) => s.name === 'Atria');
    assert.equal(atria.website, null);
    const observation = atria.sources[0].observations.find((o) => o.field === 'WEBSITE');
    assert.equal(observation.observedValue, 'https://atria.com/');
    assert.match(observation.note, /продала/);
    const drinks = await get('/suppliers?category=beverages');
    assert.ok(drinks.body.items.some((s) => s.name === 'Alta Roma'));
    dv.product_ru = 'Маргарины, спецжиры, какао-продукты, шоколад';
    dv.product_en = 'Margarines, specialty fats, cocoa products, chocolate';
    writeFileSync(path, JSON.stringify({ companies }));
    const second = run();
    assert.equal(second.status, 2, second.stderr);
    assert.equal(JSON.parse(second.stdout).review, 1);
    const sweets = await get('/suppliers?category=confectionery');
    assert.ok(!sweets.body.items.some((s) => s.name === 'DV Trading'));
    const all = await get('/suppliers?limit=100');
    const kept = all.body.items.find((s) => s.name === 'DV Trading');
    assert.ok(kept);
    assert.equal(kept.matchingOffers[0].category, null);
    const stored = await client.query(
      `SELECT reason, "rawData" FROM "${schema}"."ImportReview" WHERE "sourceUrl" = $1`,
      [dv.page],
    );
    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].rawData.brand, 'DV Trading');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ручные решения сохраняются при повторном импорте и не заменяются новой классификацией', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-decisions-'));
  const path = join(dir, 'catalog.json');
  const companies = ['approve', 'reject'].map((name) => ({
    brand: `Review ${name}`,
    category: 'Food & beverages',
    product_ru: 'Маргарины и шоколад',
    page: `https://russiaexpo.org/en/c/review-${name}`,
  }));
  const run = () =>
    spawnSync('npx', ['tsx', 'src/import/russia-expo-cli.ts', '--file', path], {
      env,
      encoding: 'utf8',
    });
  const decide = (id, body) =>
    fetch(`${base}/reviews/${id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  try {
    writeFileSync(path, JSON.stringify({ companies }));
    assert.equal(run().status, 2);
    const queue = await get('/reviews');
    const approved = queue.body.items.find((i) => i.rawData.brand === 'Review approve');
    const rejected = queue.body.items.find((i) => i.rawData.brand === 'Review reject');
    assert.ok(approved && rejected);
    assert.equal(
      (await decide(approved.id, { decision: 'approve', category: 'invalid' })).status,
      400,
    );
    assert.equal(
      (await decide(approved.id, { decision: 'approve', category: 'confectionery' })).status,
      201,
    );
    assert.equal((await decide(rejected.id, { decision: 'reject' })).status, 201);
    assert.equal((await decide(rejected.id, { decision: 'reject' })).status, 409);
    companies[0].product_ru = 'Рыба';
    companies[1].product_ru = 'Рыба';
    writeFileSync(path, JSON.stringify({ companies }));
    assert.equal(run().status, 0);
    const sweets = await get('/suppliers?category=confectionery');
    assert.ok(sweets.body.items.some((item) => item.name === 'Review approve'));
    const fish = await get('/suppliers?category=seafood');
    assert.ok(!fish.body.items.some((item) => item.name.startsWith('Review ')));
    const after = await get('/reviews');
    assert.ok(!after.body.items.some((item) => item.id === approved.id || item.id === rejected.id));
    const stored = await client.query(
      `SELECT status FROM "${schema}"."ImportReview" WHERE id = ANY($1::text[]) ORDER BY status`,
      [[approved.id, rejected.id]],
    );
    assert.deepEqual(
      stored.rows.map((row) => row.status),
      ['APPROVED', 'REJECTED'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CSV: предпросмотр, создание, повторный импорт и конфликты без изменения существующих карточек', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goulash-csv-'));
  const path = join(dir, 'suppliers.csv');
  const sample = readFileSync('prisma/suppliers-template.csv', 'utf8');
  const run = (apply = false) =>
    spawnSync(
      'node',
      [
        '--import',
        'tsx',
        'src/import/csv-import-cli.ts',
        '--file',
        path,
        ...(apply ? ['--apply'] : []),
      ],
      { env, encoding: 'utf8' },
    );
  const report = (result) => {
    assert.ok([0, 2].includes(result.status), result.stderr);
    return JSON.parse(result.stdout);
  };
  try {
    writeFileSync(path, sample);
    assert.equal(report(run()).results[0].status, 'ready');
    assert.equal(
      (await client.query(`SELECT count(*)::int AS n FROM "${schema}"."CsvImportRecord"`)).rows[0]
        .n,
      0,
    );
    assert.equal(report(run(true)).results[0].status, 'created');
    const result = await get('/suppliers?category=grain-flour');
    const imported = result.body.items.find((s) => s.name === 'Демо Поставщик');
    assert.ok(imported);
    assert.equal(imported.matchingOffers[0].priceFrom, '45.50');
    assert.deepEqual(
      imported.deliveryRegions.map((r) => r.name).sort(),
      ['Москва', 'Московская область'].sort(),
    );
    assert.equal(imported.contacts.length, 2);
    assert.equal(report(run(true)).results[0].status, 'unchanged');
    writeFileSync(path, sample.replace('45.50', '55.50'));
    assert.equal(report(run(true)).results[0].status, 'conflict');
    const current = await get('/suppliers?category=grain-flour');
    assert.equal(
      current.body.items.find((s) => s.name === 'Демо Поставщик').matchingOffers[0].priceFrom,
      '45.50',
    );
    writeFileSync(path, sample.replace('demo-001', 'demo-002'));
    assert.match(report(run()).results[0].reason, /ИНН/);
    writeFileSync(
      path,
      sample
        .replace('demo-001', 'demo-003')
        .replace('1234567890', '9876543210')
        .replace('Московская область', 'Неизвестная область'),
    );
    assert.match(report(run()).results[0].reason, /регионы/);
    const [head, line] = sample.trimEnd().split('\n');
    writeFileSync(path, `${head}\n${line}\n${line}\n`);
    assert.deepEqual(
      report(run(true)).results.map((row) => row.status),
      ['conflict', 'conflict'],
    );
    const invalid = sample
      .replace('demo-001', 'demo-004')
      .replace('1234567890', '9876543210')
      .replace('sales@supplier.com', 'wrong');
    writeFileSync(path, invalid);
    assert.equal(report(run(true)).results[0].status, 'invalid');
    assert.equal(
      (await client.query(`SELECT count(*)::int AS n FROM "${schema}"."CsvImportRecord"`)).rows[0]
        .n,
      1,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CSV API: шаблон, предпросмотр без записи, импорт и ошибки файла', async () => {
  const template = await fetch(`${base}/csv/template`);
  assert.equal(template.status, 200);
  assert.match(template.headers.get('content-type'), /text\/csv/);
  const sample = (await template.text())
    .replace('demo-001', 'http-001')
    .replace('1234567890', '8765432109')
    .replace('Демо Поставщик', 'HTTP поставщик');
  const send = (path, body, headers = { 'Content-Type': 'application/octet-stream' }) =>
    fetch(`${base}/csv/${path}`, { method: 'POST', headers, body });
  let result = await send('preview', sample);
  assert.equal(result.status, 201);
  assert.equal((await result.json()).results[0].status, 'ready');
  assert.equal(
    (await get('/suppliers?category=grain-flour')).body.items.some(
      (item) => item.name === 'HTTP поставщик',
    ),
    false,
  );
  result = await send('import', sample);
  assert.equal(result.status, 201);
  assert.equal((await result.json()).results[0].status, 'created');
  assert.equal((await send('import', sample).then((r) => r.json())).results[0].status, 'unchanged');
  assert.equal((await send('preview', '')).status, 400);
  assert.equal((await send('preview', new Uint8Array([0xff]))).status, 400);
  assert.equal((await send('preview', 'bad', { 'Content-Type': 'text/plain' })).status, 400);
  const large = await send('preview', new Uint8Array(5 * 1024 * 1024 + 1));
  assert.equal(large.status, 413);
});

test('служебные API отключены, когда пароль не настроен', async () => {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const disabled = spawn('node', ['dist/main.js'], {
    env: { ...env, ADMIN_PASSWORD: '', CORS_ALLOWED_ORIGINS: '', PORT: String(port) },
    stdio: 'ignore',
  });
  try {
    let response;
    for (let i = 0; i < 100; i++) {
      if (disabled.exitCode !== null) throw new Error('API не запустился');
      try {
        response = await fetch(`http://127.0.0.1:${port}/api/csv/template`);
        break;
      } catch {
        await delay(100);
      }
    }
    assert.equal(response?.status, 404);
    const cors = await fetch(`http://127.0.0.1:${port}/api/categories`, {
      headers: { Origin: 'https://frontend.example' },
    });
    assert.equal(cors.headers.get('access-control-allow-origin'), null);
    const upload = await fetch(`http://127.0.0.1:${port}/api/csv/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: 'anything',
    });
    assert.equal(upload.status, 404);
    const parser = await fetch(`http://127.0.0.1:${port}/api/russia-expo/job`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 30 }),
    });
    assert.equal(parser.status, 404);
  } finally {
    if (disabled.exitCode === null) {
      disabled.kill('SIGTERM');
      await new Promise((resolve) => disabled.once('exit', resolve));
    }
  }
});

test('параметры запуска сбора проверяются до обращения к источнику', async () => {
  for (const body of [
    {},
    { limit: 0 },
    { limit: 1001 },
    { limit: 1.5 },
    { limit: '30' },
    { limit: 30, url: 'https://example.com' },
  ]) {
    const response = await fetch(`${base}/russia-expo/job`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
  }
  const current = await get('/russia-expo/job');
  assert.equal(current.status, 200);
  assert.equal(current.body.job, null);
});

test('CSV конфликты: предпросмотр, выбор полей, источник, повтор и устаревшая карточка', async () => {
  const sample = readFileSync('prisma/suppliers-template.csv', 'utf8');
  const changed = sample
    .replace('https://example.com,', 'https://new.example.org,')
    .replace('+79991234567', '+79990001122');
  const send = (path, body) =>
    fetch(`${base}/csv/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body,
    });
  const decide = (id, body) =>
    fetch(`${base}/csv-reviews/${id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const before = await get('/csv-reviews');
  const preview = await (await send('preview', changed)).json();
  assert.equal(preview.results[0].status, 'conflict');
  assert.equal((await get('/csv-reviews')).body.items.length, before.body.items.length);
  assert.equal((await (await send('import', changed)).json()).results[0].status, 'conflict');
  let queue = (await get('/csv-reviews')).body.items;
  const review = queue.find(
    (r) => r.externalId === 'demo-001' && r.rawData.website === 'https://new.example.org',
  );
  assert.ok(review?.snapshot);
  assert.equal(review.snapshot.current.website, 'https://example.com');
  const wrong = await decide(review.id, {
    decision: 'accept',
    fields: ['website'],
    version: 'stale',
  });
  assert.equal(wrong.status, 409);
  assert.equal(
    (
      await decide(review.id, {
        decision: 'accept',
        fields: ['website', 'phone'],
        version: review.snapshot.version,
      })
    ).status,
    201,
  );
  const result = await get('/suppliers?category=grain-flour');
  const supplier = result.body.items.find((s) => s.name === 'Демо Поставщик');
  assert.equal(supplier.website, 'https://new.example.org');
  assert.ok(supplier.contacts.some((c) => c.value === '+79990001122'));
  assert.ok(supplier.contacts.some((c) => c.value === '+79991234567'));
  assert.ok(
    supplier.sources.some((s) =>
      s.observations.some(
        (o) => o.field === 'WEBSITE' && o.observedValue === 'https://new.example.org',
      ),
    ),
  );
  assert.equal((await (await send('import', changed)).json()).results[0].status, 'unchanged');
  const stored = await client.query(
    `SELECT status, decision FROM "${schema}"."CsvReview" WHERE id=$1`,
    [review.id],
  );
  assert.equal(stored.rows[0].status, 'APPROVED');
  assert.deepEqual(stored.rows[0].decision.fields, ['website', 'phone']);
  const next = changed.replace('https://new.example.org', 'https://third.example.org');
  await send('import', next);
  queue = (await get('/csv-reviews')).body.items;
  const pending = queue.find(
    (r) => r.externalId === 'demo-001' && r.rawData.website === 'https://third.example.org',
  );
  assert.ok(pending);
  assert.equal((await decide(pending.id, { decision: 'reject' })).status, 201);
  await send('import', next);
  assert.ok(!(await get('/csv-reviews')).body.items.some((r) => r.id === pending.id));
  assert.equal(
    (await get('/suppliers?category=grain-flour')).body.items.find(
      (s) => s.name === 'Демо Поставщик',
    ).website,
    'https://new.example.org',
  );
});

test('CSV: несколько товаров существующего поставщика проходят раздельную проверку', async () => {
  const sample = readFileSync('prisma/suppliers-template.csv', 'utf8');
  const [head, line] = sample.trimEnd().split('\n');
  const first = line
    .replace('demo-001', 'offer-a')
    .replace('Мука пшеничная, высший сорт', 'Мука ржаная');
  const second = line
    .replace('demo-001', 'offer-b')
    .replace('Мука пшеничная, высший сорт', 'Мука рисовая');
  const body = `${head}\n${first}\n${second}\n`;
  const response = await fetch(`${base}/csv/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body,
  });
  assert.deepEqual(
    (await response.json()).results.map((r) => r.status),
    ['conflict', 'conflict'],
  );
  const list = async () => (await get('/csv-reviews')).body.items;
  const decide = (item) =>
    fetch(`${base}/csv-reviews/${item.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'accept',
        fields: ['product'],
        version: item.snapshot.version,
      }),
    });
  let reviews = await list();
  const a = reviews.find((r) => r.externalId === 'offer-a'),
    b = reviews.find((r) => r.externalId === 'offer-b');
  assert.ok(a && b);
  assert.equal((await decide(a)).status, 201);
  assert.equal((await decide(b)).status, 409);
  reviews = await list();
  assert.equal((await decide(reviews.find((r) => r.id === b.id))).status, 201);
  const result = await get('/suppliers?category=grain-flour');
  const supplier = result.body.items.find((s) => s.name === 'Демо Поставщик');
  assert.ok(supplier.matchingOffers.some((o) => o.name === 'Мука ржаная'));
  assert.ok(supplier.matchingOffers.some((o) => o.name === 'Мука рисовая'));
  const records = await client.query(
    `SELECT "createdSupplier" FROM "${schema}"."CsvImportRecord" WHERE "externalId" IN ('offer-a', 'offer-b')`,
  );
  assert.deepEqual(
    records.rows.map((r) => r.createdSupplier),
    [false, false],
  );
});

test('Russia Expo не перезаписывает сайт, вручную принятый из CSV', async () => {
  const sample = readFileSync('prisma/suppliers-template.csv', 'utf8')
    .replace('demo-001', 'fish-csv')
    .replace('1234567890', '7722302638')
    .replace('Демо Поставщик', '5 Морей')
    .replace('https://example.com,', 'https://fish.example.org,');
  await fetch(`${base}/csv/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: sample,
  });
  const queue = (await get('/csv-reviews')).body.items;
  const review = queue.find((r) => r.externalId === 'fish-csv');
  assert.ok(review?.snapshot);
  const accepted = await fetch(`${base}/csv-reviews/${review.id}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      decision: 'accept',
      fields: ['website'],
      version: review.snapshot.version,
    }),
  });
  assert.equal(accepted.status, 201);
  const run = spawnSync(
    'npx',
    ['tsx', 'src/import/russia-expo-cli.ts', '--file', 'test/fixtures/russia-expo-sample.json'],
    { env, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr);
  const result = await get('/suppliers?category=seafood');
  assert.equal(
    result.body.items.find((s) => s.name === '5 Морей').website,
    'https://fish.example.org',
  );
});

test('дополнительная открытая выборка импортируется без повторных записей', async () => {
  const args = [
    'tsx',
    'src/import/csv-import-cli.ts',
    '--file',
    'prisma/suppliers-curated-2026-12-04.csv',
    '--apply',
  ];
  const first = spawnSync('npx', args, { env, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(
    JSON.parse(first.stdout).results.map((row) => row.status),
    ['created', 'created', 'created'],
  );
  const repeat = spawnSync('npx', args, { env, encoding: 'utf8' });
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.deepEqual(
    JSON.parse(repeat.stdout).results.map((row) => row.status),
    ['unchanged', 'unchanged', 'unchanged'],
  );
  const records = await client.query(
    `SELECT count(*)::int AS count FROM "${schema}"."CsvImportRecord" WHERE "externalId" IN ('td-zarya-coffee-001', 'flytex-mixes-001', 'greenplat-food-pack-001')`,
  );
  assert.equal(records.rows[0].count, 3);
});

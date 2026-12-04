import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import 'dotenv/config';

test('чистая база: справочники, реальные поставщики и повторный безопасный запуск', async () => {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set('schema', schema);
  const env = { ...process.env, DATABASE_URL: url.toString() };
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const run = (args) => spawnSync('npx', args, { env, encoding: 'utf8' });
  try {
    const migration = run(['prisma', 'migrate', 'deploy']);
    assert.equal(migration.status, 0, migration.stderr || migration.stdout);
    await client.query(
      `INSERT INTO "${schema}"."Category" (id, name, slug) VALUES ('conflict', 'Молочная продукция', 'other')`,
    );
    const conflict = run(['tsx', 'prisma/init-reference.ts']);
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stderr, /название уже используется/);
    assert.equal(
      (await client.query(`SELECT count(*)::int AS n FROM "${schema}"."Region"`)).rows[0].n,
      0,
    );
    assert.equal(
      (await client.query(`SELECT count(*)::int AS n FROM "${schema}"."Category"`)).rows[0].n,
      1,
    );
    await client.query(`DELETE FROM "${schema}"."Category" WHERE id = 'conflict'`);
    const first = run(['tsx', 'prisma/init-reference.ts']);
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(JSON.parse(first.stdout), { addedCategories: 12, addedRegions: 10 });
    assert.equal(
      (await client.query(`SELECT count(*)::int AS n FROM "${schema}"."Supplier"`)).rows[0].n,
      0,
    );
    await client.query(
      `UPDATE "${schema}"."Category" SET name = 'Сохранённое название' WHERE slug = 'dairy'`,
    );
    await client.query(
      `UPDATE "${schema}"."Region" SET "federalDistrict" = 'Сохранённое значение' WHERE name = 'Москва'`,
    );
    for (const file of [
      'prisma/suppliers-open-2026-12-03.csv',
      'prisma/suppliers-regions-2026-12-03.csv',
    ]) {
      const imported = run(['tsx', 'src/import/csv-import-cli.ts', '--file', file, '--apply']);
      assert.equal(imported.status, 0, imported.stderr || imported.stdout);
      assert.ok(JSON.parse(imported.stdout).results.every((row) => row.status === 'created'));
    }
    assert.equal(
      (await client.query(`SELECT count(*)::int AS n FROM "${schema}"."Supplier"`)).rows[0].n,
      11,
    );
    await client.query(
      `INSERT INTO "${schema}"."SupplierNote" (id, "supplierId", text) SELECT 'keep-note', id, 'Не удалять' FROM "${schema}"."Supplier" WHERE name='Динас'`,
    );
    const second = run(['tsx', 'prisma/init-reference.ts']);
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(JSON.parse(second.stdout), { addedCategories: 0, addedRegions: 0 });
    assert.equal(
      (await client.query(`SELECT name FROM "${schema}"."Category" WHERE slug='dairy'`)).rows[0]
        .name,
      'Сохранённое название',
    );
    assert.equal(
      (await client.query(`SELECT "federalDistrict" FROM "${schema}"."Region" WHERE name='Москва'`))
        .rows[0].federalDistrict,
      'Сохранённое значение',
    );
    for (const file of [
      'prisma/suppliers-open-2026-12-03.csv',
      'prisma/suppliers-regions-2026-12-03.csv',
    ]) {
      const repeat = run(['tsx', 'src/import/csv-import-cli.ts', '--file', file, '--apply']);
      assert.equal(repeat.status, 0, repeat.stderr);
      assert.ok(JSON.parse(repeat.stdout).results.every((row) => row.status === 'unchanged'));
    }
    assert.equal(
      (await client.query(`SELECT count(*)::int AS n FROM "${schema}"."Supplier"`)).rows[0].n,
      11,
    );
    assert.equal(
      (await client.query(`SELECT text FROM "${schema}"."SupplierNote" WHERE id = 'keep-note'`))
        .rows[0].text,
      'Не удалять',
    );
    assert.equal(
      (
        await client.query(
          `SELECT count(*)::int AS n FROM "${schema}"."Supplier" WHERE "sourceName" = 'Демонстрационный набор MVP'`,
        )
      ).rows[0].n,
      0,
    );
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});

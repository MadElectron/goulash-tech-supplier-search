import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import 'dotenv/config';

test('миграция сохраняет поставщика, заметку и прежний источник', async () => {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(
      await readFile('prisma/migrations/20261201162111_init/migration.sql', 'utf8'),
    );
    await client.query(
      `INSERT INTO "Supplier" (id, name, type, city, region, "sourceUrl", "sourceName", "sourceCollectedAt", "updatedAt") VALUES ('old', 'Поставщик', 'FARM', 'Москва', 'Москва', 'https://supplier.test', 'Сайт', '2025-01-01', now())`,
    );
    await client.query(
      `INSERT INTO "SupplierNote" (id, "supplierId", text) VALUES ('note', 'old', 'Не удалять')`,
    );
    await client.query(
      await readFile(
        'prisma/migrations/20261202000000_add_source_observations/migration.sql',
        'utf8',
      ),
    );
    const source = await client.query(
      'SELECT "supplierId", "sourceUrl", status FROM "SourceRecord"',
    );
    assert.deepEqual(source.rows, [
      { supplierId: 'old', sourceUrl: 'https://supplier.test', status: 'NEEDS_REVIEW' },
    ]);
    const note = await client.query('SELECT text FROM "SupplierNote" WHERE id = $1', ['note']);
    assert.equal(note.rows[0].text, 'Не удалять');
    assert.equal(
      (await client.query('SELECT count(*)::int AS count FROM "SupplierFieldObservation"')).rows[0]
        .count,
      0,
    );
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});

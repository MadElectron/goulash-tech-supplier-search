import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findPassword, loginFailure } from '../scripts/audit-helpers.mjs';

test('локальный пароль читается из env, явный пароль имеет приоритет', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'audit-test-'));
  try {
    const path = join(dir, '.env');
    await writeFile(path, 'ADMIN_PASSWORD="local-secret"\n');
    const base = new URL('http://localhost:5173');
    assert.deepEqual(await findPassword(base, '', path), {
      password: 'local-secret',
      source: 'local',
    });
    assert.deepEqual(await findPassword(base, 'explicit-secret', path), {
      password: 'explicit-secret',
      source: 'environment',
    });
    assert.equal(await findPassword(base, '', join(dir, 'missing')), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('локальный пароль автоматически не применяется к публичному адресу', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'audit-test-'));
  try {
    const path = join(dir, '.env');
    await writeFile(path, 'ADMIN_PASSWORD=local-secret\n');
    const base = new URL('https://example.org');
    assert.equal(await findPassword(base, '', path), null);
    assert.deepEqual(await findPassword(base, 'explicit-secret', path), {
      password: 'explicit-secret',
      source: 'environment',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ошибки входа объясняют неверный пароль, блокировку и неправильный адрес', () => {
  assert.match(loginFailure(401), /Неверный пароль/);
  assert.match(loginFailure(429, '61'), /2 мин/);
  assert.match(loginFailure(403), /APP_ORIGIN/);
});

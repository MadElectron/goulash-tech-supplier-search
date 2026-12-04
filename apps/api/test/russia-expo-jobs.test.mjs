import test from 'node:test';
import assert from 'node:assert/strict';
import { RussiaExpoJobs } from '../src/import/russia-expo-jobs.ts';

const tick = () => new Promise((resolve) => setImmediate(resolve));
test('сбор выполняется в фоне, второй запуск отклоняется, результат сохраняется', async () => {
  let release;
  const download = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  let received;
  const report = { examined: 1, created: 1, updated: 0, skipped: 0, review: 0, errors: [] };
  const jobs = new RussiaExpoJobs(download, async (catalog, limit) => {
    received = { catalog, limit };
    return report;
  });
  assert.equal(jobs.current(), null);
  const job = jobs.start(30);
  assert.equal(job.stage, 'fetching');
  assert.throws(() => jobs.start(5), /Сбор уже выполняется/);
  release('{"items":[]}');
  await tick();
  assert.deepEqual(received, { catalog: { items: [] }, limit: 30 });
  assert.equal(job.status, 'completed');
  assert.deepEqual(job.report, report);
  assert.ok(job.finishedAt);
  assert.notEqual(jobs.start(5).id, job.id);
});

test('ошибка источника отображается безопасным сообщением и позволяет повторный запуск', async () => {
  const jobs = new RussiaExpoJobs(
    async () => 'not json',
    async () => {
      throw new Error('unexpected');
    },
  );
  const job = jobs.start(1);
  await tick();
  assert.equal(job.status, 'failed');
  assert.match(job.error, /Не удалось/);
  assert.equal(job.report, null);
  assert.ok(job.finishedAt);
});

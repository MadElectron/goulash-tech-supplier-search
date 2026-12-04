import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const browsers = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
let executablePath;
for (const browser of browsers) {
  try {
    await access(browser);
    executablePath = browser;
    break;
  } catch {}
}

test(
  'вход, проверка категорий, выход и доступность публичного поиска',
  { skip: !executablePath && 'Нужен Chrome или CHROME_PATH' },
  async () => {
    let active = false,
      unavailable = false,
      csrfChecked = false;
    const decisions = [];
    const server = createServer(async (req, res) => {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (path.startsWith('/api/')) {
        res.setHeader('Content-Type', 'application/json');
        if (path === '/api/auth/session') {
          res.statusCode = unavailable ? 503 : active ? 200 : 401;
          return res.end(
            JSON.stringify(
              active && !unavailable
                ? { authenticated: true, csrfToken: 'csrf-test' }
                : { error: {} },
            ),
          );
        }
        if (path === '/api/auth/login') {
          active = true;
          return res.end(JSON.stringify({ authenticated: true }));
        }
        if (path === '/api/auth/logout') {
          csrfChecked = req.headers['x-csrf-token'] === 'csrf-test';
          if (!csrfChecked) {
            res.statusCode = 403;
            return res.end('{}');
          }
          active = false;
          return res.end(JSON.stringify({ authenticated: false }));
        }
        if (path === '/api/russia-expo/job') return res.end(JSON.stringify({ job: null }));
        if (path === '/api/categories')
          return res.end(
            JSON.stringify({ items: [{ slug: 'dairy', name: 'Молочная продукция' }] }),
          );
        if (path === '/api/regions') return res.end(JSON.stringify({ items: [] }));
        if (path === '/api/reviews')
          return res.end(
            JSON.stringify({
              items: ['one', 'two'].map((id) => ({
                id,
                sourceName: 'Russia Expo',
                sourceUrl: 'https://example.org',
                reason: 'Проверить',
                rawData: { brand: `Поставщик ${id}` },
              })),
              nextCursor: null,
            }),
          );
        if (path === '/api/csv-reviews')
          return res.end(JSON.stringify({ items: [], nextCursor: null }));
        if (path.startsWith('/api/reviews/') && req.method === 'POST') {
          let body = '';
          for await (const chunk of req) body += chunk;
          decisions.push(JSON.parse(body));
          await new Promise((resolve) => setTimeout(resolve, 400));
          return res.end(JSON.stringify({ status: 'ok' }));
        }
        if (path === '/api/suppliers')
          return res.end(
            JSON.stringify({ items: [], pagination: { page: 1, total: 0, totalPages: 0 } }),
          );
        res.statusCode = 404;
        return res.end('{}');
      }
      const file =
        path.startsWith('/assets/') || path === '/favicon.svg'
          ? join(dist, path)
          : join(dist, 'index.html');
      try {
        const data = await readFile(file);
        res.setHeader(
          'Content-Type',
          { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[
            extname(file)
          ] || 'text/html',
        );
        res.end(data);
      } catch {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
      browser = await puppeteer.launch({ executablePath, headless: true });
      const page = await browser.newPage();
      await page.setViewport({ width: 320, height: 800 });
      const base = `http://127.0.0.1:${server.address().port}`;
      await page.goto(`${base}/import`);
      await page.waitForSelector('#admin-password', { visible: true });
      await page.type('#admin-password', 'test-password');
      await page.click('button[type="submit"]');
      await page.waitForFunction(() =>
        document.querySelector('h1')?.textContent?.includes('Импорт поставщиков'),
      );
      await page.goto(`${base}/review`);
      await page.waitForSelector('.review-card');
      assert.equal(
        await page.$eval('.review-card .el-button--primary', (button) => button.disabled),
        true,
      );
      assert.equal(
        await page.$eval(
          '.review-card .el-button:not(.el-button--primary)',
          (button) => button.disabled,
        ),
        false,
      );
      await page.click('.review-card .el-button:not(.el-button--primary)');
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.review-card .el-button')].every(
          (button) => button.disabled,
        ),
      );
      await page.waitForFunction(() => document.querySelectorAll('.review-card').length === 1);
      assert.deepEqual(decisions[0], { decision: 'reject' });
      assert.equal(
        await page.$eval('.review-card .el-button--primary', (button) => button.disabled),
        true,
      );
      await page.click('.review-card .el-select');
      await page.waitForSelector('.el-select-dropdown__item', { visible: true });
      await page.click('.el-select-dropdown__item');
      await page.waitForFunction(
        () => !document.querySelector('.review-card .el-button--primary').disabled,
      );
      await page.click('.review-card .el-button--primary');
      await page.waitForFunction(() => document.querySelectorAll('.review-card').length === 0);
      assert.deepEqual(decisions[1], { decision: 'approve', category: 'dairy' });
      await page.waitForSelector('.auth-status', { visible: true });
      assert.equal(
        await page.$eval('.tools-trigger', (element) => {
          const rect = element.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= window.innerWidth;
        }),
        true,
      );
      await Promise.all([page.waitForNavigation(), page.click('a.home')]);
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.auth-status', { visible: true });
      assert.equal(
        await page.$eval('.auth-status', (element) => element.textContent.trim()),
        'Вы вошли',
      );
      assert.equal(await page.$('.tools-trigger .auth-status'), null);
      assert.equal(await page.$('.header-badge'), null);
      assert.equal(
        await page.$eval('.auth-status', (element) => {
          const rect = element.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= window.innerWidth;
        }),
        true,
      );
      assert.equal(
        await page.$eval('.brand', (element) => {
          const logo = element.getBoundingClientRect();
          const menu = document.querySelector('.tools-nav').getBoundingClientRect();
          return logo.right <= menu.left;
        }),
        true,
      );
      assert.equal(
        await page.$eval('.tools-trigger', (element) => {
          const rect = element.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= window.innerWidth;
        }),
        true,
      );
      await page.click('.tools-trigger');
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.el-dropdown-menu__item')].some((item) =>
          item.textContent?.includes('Выйти'),
        ),
      );
      await page.click('.tools-trigger');
      active = false;
      await Promise.all([
        page.waitForResponse(
          (response) => response.url().endsWith('/api/auth/session') && response.status() === 401,
        ),
        page.click('.tools-trigger'),
      ]);
      await page.waitForFunction(
        () =>
          ![...document.querySelectorAll('.el-dropdown-menu__item')].some((item) =>
            item.textContent?.includes('Выйти'),
          ),
      );
      assert.equal(await page.$('.auth-status'), null);
      await page.goto(`${base}/import`);
      await page.waitForSelector('#admin-password', { visible: true });
      await page.type('#admin-password', 'test-password');
      await page.click('button[type="submit"]');
      await page.waitForFunction(() =>
        document.querySelector('h1')?.textContent?.includes('Импорт поставщиков'),
      );
      await Promise.all([page.waitForNavigation(), page.click('a.home')]);
      await page.click('.tools-trigger');
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.el-dropdown-menu__item')].some((item) =>
          item.textContent?.includes('Выйти'),
        ),
      );
      await Promise.all([
        page.waitForNavigation(),
        page.evaluate(() =>
          [...document.querySelectorAll('.el-dropdown-menu__item')]
            .find((item) => item.textContent?.includes('Выйти'))
            .click(),
        ),
      ]);
      assert.equal(active, false);
      assert.equal(csrfChecked, true);
      assert.equal(await page.$('.auth-status'), null);
      await page.goto(`${base}/import`);
      await page.waitForSelector('#admin-password', { visible: true });
      unavailable = true;
      await page.goto(base);
      await page.waitForSelector('.search-submit');
      await page.click('.search-submit');
      await page.waitForFunction(() => document.body.textContent.includes('Ничего не найдено'));
    } finally {
      if (browser) await browser.close();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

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
  'выход виден на главной после входа и обновления; поиск не зависит от проверки сессии',
  { skip: !executablePath && 'Нужен Chrome или CHROME_PATH' },
  async () => {
    let active = false,
      unavailable = false,
      csrfChecked = false;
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
        if (path === '/api/categories' || path === '/api/regions')
          return res.end(JSON.stringify({ items: [] }));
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

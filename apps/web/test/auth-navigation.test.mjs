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
      csrfChecked = false,
      showSuppliers = false,
      supplierHidden = false;
    let job = null;
    const decisions = [];
    const supplierQueries = [];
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
        if (path === '/api/russia-expo/job') {
          if (req.method === 'POST')
            job = {
              id: 'job-one',
              status: 'running',
              stage: 'fetching',
              limit: 30,
              report: null,
              error: null,
            };
          return res.end(JSON.stringify({ job }));
        }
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
        if (path === '/api/supplier-management/hidden') {
          if (!active) {
            res.statusCode = 401;
            return res.end('{}');
          }
          return res.end(
            JSON.stringify({
              items: supplierHidden
                ? [{ id: 'real', name: 'Поставщик', city: null, hiddenAt: '2026-12-06T00:00:00Z' }]
                : [],
              pagination: { page: 1, totalPages: supplierHidden ? 1 : 0 },
            }),
          );
        }
        if (path === '/api/supplier-management/real/visibility') {
          if (!active || req.headers['x-csrf-token'] !== 'csrf-test') {
            res.statusCode = 403;
            return res.end('{}');
          }
          let body = '';
          for await (const chunk of req) body += chunk;
          supplierHidden = JSON.parse(body).hidden;
          return res.end(JSON.stringify({ id: 'real', hidden: supplierHidden }));
        }
        if (path === '/api/suppliers/export.csv') {
          supplierQueries.push(new URL(req.url, 'http://localhost').searchParams);
          res.setHeader('Content-Type', 'text/csv');
          return res.end('name\nexample');
        }
        if (path === '/api/suppliers') {
          supplierQueries.push(new URL(req.url, 'http://localhost').searchParams);
          const basic = {
            type: 'UNKNOWN',
            city: null,
            region: null,
            matchingOffers: [],
            deliveryRegions: [],
            supplierCategories: [],
            minOrderValue: null,
            minOrderUnit: null,
            deliveryTerms: null,
            certificates: { status: 'UNVERIFIED', count: 0 },
          };
          const items = showSuppliers
            ? [
                {
                  ...basic,
                  id: 'real',
                  name: 'Поставщик',
                  website: 'https://supplier.test',
                  contacts: [
                    { type: 'EMAIL', value: 'sales@example.org', label: null, isPrimary: false },
                    {
                      type: 'PHONE',
                      value: '+79990000000',
                      label: 'Отдел продаж',
                      isPrimary: true,
                    },
                  ],
                  source: {
                    name: 'Источник',
                    url: 'https://supplier.test',
                    collectedAt: '2026-12-04T00:00:00.000Z',
                  },
                },
                {
                  ...basic,
                  id: 'site-only',
                  name: 'Только сайт',
                  website: 'https://site.example.org',
                  contacts: [],
                  source: {
                    name: 'Источник сайта',
                    url: 'https://site.example.org',
                    collectedAt: '2026-12-04T00:00:00.000Z',
                  },
                },
                {
                  ...basic,
                  id: 'demo',
                  name: 'Демо Поставщик',
                  website: 'https://example.com',
                  contacts: [
                    { type: 'PHONE', value: '+79991234567', label: null, isPrimary: true },
                    { type: 'EMAIL', value: 'sales@supplier.com', label: null, isPrimary: false },
                  ],
                  source: {
                    name: 'Демонстрационный источник',
                    url: 'https://example.com/supplier',
                    collectedAt: '2026-12-04T00:00:00.000Z',
                  },
                },
              ]
            : [];
          return res.end(
            JSON.stringify({
              items: items.filter((item) => !supplierHidden || item.id !== 'real'),
              pagination: {
                page: 1,
                total: items.length - (supplierHidden && items.length ? 1 : 0),
                totalPages: items.length ? 1 : 0,
              },
            }),
          );
        }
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
      await page.click('.panel .el-button--primary');
      await page.waitForFunction(() => document.body.textContent.includes('Сбор данных запущен'));
      await page.goto(`${base}/review`);
      await page.waitForSelector('.review-card');
      await page.waitForFunction(() => document.querySelector('.auth-status'));
      assert.equal(
        await page.evaluate(() => document.body.textContent.includes('Сбор данных запущен')),
        false,
      );
      job = {
        ...job,
        status: 'completed',
        report: { examined: 1, created: 1, updated: 0, skipped: 0, review: 0, errors: [] },
      };
      await page.waitForFunction(() => document.body.textContent.includes('Сбор данных завершён'));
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
      showSuppliers = true;
      await page.click('.search-submit');
      await page.waitForSelector('.supplier-card');
      for (const width of [390, 320]) {
        await page.setViewport({ width, height: 844 });
        const overflow = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          offenders: [...document.querySelectorAll('body *')]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.width &&
                (r.right > innerWidth + 1 || r.left < -1) &&
                getComputedStyle(el).position !== 'fixed'
              );
            })
            .map((el) => ({
              tag: el.tagName,
              className: String(el.className),
              text: el.textContent?.trim().slice(0, 50),
              right: Math.round(el.getBoundingClientRect().right),
            }))
            .slice(0, 10),
        }));
        assert.ok(overflow.scroll <= overflow.width, JSON.stringify(overflow));
      }
      await page.setViewport({ width: 320, height: 800 });
      assert.deepEqual(
        await page.$$eval('.supplier-card:first-child .contact-row > span:first-child', (items) =>
          items.map((item) => item.textContent.trim()),
        ),
        ['Телефон', 'Email', 'Сайт'],
      );
      assert.equal(
        await page.$eval('.supplier-card:first-child a[href^="tel:"]', (link) =>
          link.getAttribute('href'),
        ),
        'tel:+79990000000',
      );
      assert.equal(
        await page.$eval('.supplier-card:first-child a[href^="mailto:"]', (link) =>
          link.getAttribute('href'),
        ),
        'mailto:sales@example.org',
      );
      assert.equal(
        await page.$eval('.supplier-card:nth-child(2) .contact-row a', (link) =>
          link.getAttribute('href'),
        ),
        'https://site.example.org/',
      );
      assert.match(
        await page.$eval('.supplier-card:last-child', (card) => card.textContent),
        /Демонстрационные данные/,
      );
      assert.equal(await page.$('.supplier-card:last-child a[href^="tel:"]'), null);
      assert.equal(await page.$('.supplier-card:last-child a[href^="mailto:"]'), null);
      assert.equal(await page.$('.supplier-card:last-child a[href*="example.com"]'), null);
      await page.click('.supplier-card:first-child .compare-button');
      await page.click('.supplier-card:last-child .compare-button');
      await page.click('.compare-bar .el-button--primary');
      await page.waitForSelector('.compare-dialog', { visible: true });
      assert.equal(await page.$('.compare-dialog a[href="tel:+79991234567"]'), null);
      assert.equal(await page.$('.compare-dialog a[href="mailto:sales@supplier.com"]'), null);
      await page.click('.compare-dialog .el-dialog__headerbtn');
      await page.waitForSelector('.compare-dialog', { hidden: true });
      await page.click('.supplier-card:first-child .hide-button');
      await page.waitForSelector('.el-message-box', { visible: true });
      await page.click('.el-message-box .el-button--primary');
      await page.waitForFunction(
        () =>
          ![...document.querySelectorAll('.supplier-card h3')].some(
            (item) => item.textContent === 'Поставщик',
          ),
      );
      assert.equal(supplierHidden, true);
      await page.goto(`${base}/hidden`);
      await page.waitForSelector('.hidden-list li');
      await page.click('.hidden-list button');
      await page.waitForFunction(() =>
        document.body.textContent.includes('Скрытых поставщиков пока нет'),
      );
      assert.equal(supplierHidden, false);
      await page.goto(base);
      await page.waitForSelector('.auth-status', { visible: true });
      await page.click('.search-submit');
      await page.waitForSelector('.supplier-card');
      await page.click('.availability summary');
      for (const checkbox of await page.$$('.availability .el-checkbox')) await checkbox.click();
      await page.click('.search-submit');
      await page.waitForFunction(() =>
        document.querySelector('#results-title')?.textContent.includes('Результаты поиска'),
      );
      await page.waitForSelector('.export-actions button');
      const searchQuery = supplierQueries.at(-1);
      for (const key of ['hasContacts', 'hasPrice', 'hasDelivery', 'hasDocuments'])
        assert.equal(searchQuery.get(key), 'true');
      await Promise.all([
        page.waitForResponse((response) => response.url().includes('/api/suppliers/export.csv')),
        page.click('.export-actions button'),
      ]);
      const exportQuery = supplierQueries.at(-1);
      for (const key of ['hasContacts', 'hasPrice', 'hasDelivery', 'hasDocuments'])
        assert.equal(exportQuery.get(key), 'true');
      await page.click('.search-reset');
      assert.equal(await page.$('.results'), null);
      assert.equal(await page.$eval('.availability', (element) => element.open), false);
      assert.equal(
        await page.$$eval('.availability input:checked', (elements) => elements.length),
        0,
      );
      showSuppliers = false;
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
      for (const section of ['/import', '/review']) {
        await page.goto(`${base}/import`);
        await page.waitForSelector('#admin-password', { visible: true });
        await page.type('#admin-password', 'test-password');
        await page.click('button[type="submit"]');
        await page.waitForSelector('.auth-status', { visible: true });
        if (section === '/review') {
          await page.goto(`${base}/review`);
          await page.waitForSelector('.auth-status', { visible: true });
        }
        await page.evaluate(() => {
          sessionStorage.removeItem('logout-login-flash');
          new MutationObserver(() => {
            if (document.querySelector('.auth-shell'))
              sessionStorage.setItem('logout-login-flash', 'yes');
          }).observe(document.body, { subtree: true, childList: true });
        });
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
        assert.equal(
          await page.evaluate(() => sessionStorage.getItem('logout-login-flash')),
          null,
          section,
        );
        assert.equal(new URL(page.url()).pathname, '/');
        assert.equal(active, false);
      }
      await page.goto(`${base}/import`);
      await page.waitForSelector('#admin-password', { visible: true });
      active = true;
      showSuppliers = true;
      const mobile = await browser.newPage();
      await mobile.setViewport({
        width: 390,
        height: 844,
        isMobile: true,
        deviceScaleFactor: 3,
        hasTouch: true,
      });
      /** Проверяет, что страница целиком помещается по ширине экрана. */
      async function assertMobileWidth(label) {
        const widths = await mobile.evaluate(() => ({
          viewport: document.documentElement.clientWidth,
          content: document.documentElement.scrollWidth,
        }));
        assert.ok(widths.content <= widths.viewport, `${label}: ${JSON.stringify(widths)}`);
      }
      await mobile.goto(base);
      await mobile.waitForSelector('.search-submit');
      const searchFonts = await mobile.$$eval('.search-field .el-select__input', (elements) =>
        elements.map((element) => parseFloat(getComputedStyle(element).fontSize)),
      );
      assert.equal(searchFonts.length, 2);
      assert.ok(searchFonts.every((size) => size >= 16));
      await assertMobileWidth('Главная');
      assert.ok(
        (await mobile.$eval('.hero h1', (element) =>
          parseFloat(getComputedStyle(element).fontSize),
        )) <= 36,
      );
      await mobile.click('.search-submit');
      await mobile.waitForSelector('.supplier-card');
      await assertMobileWidth('Каталог');
      await mobile.click('.supplier-card:first-child .compare-button');
      await mobile.click('.supplier-card:last-child .compare-button');
      await mobile.click('.compare-bar .el-button--primary');
      await mobile.waitForSelector('.compare-dialog', { visible: true });
      await assertMobileWidth('Сравнение');
      for (const [route, selector] of [
        ['/import', '#source-heading'],
        ['/review', '.review-card'],
        ['/hidden', '.hidden-page'],
      ]) {
        await mobile.goto(`${base}${route}`);
        await mobile.waitForSelector(selector);
        if (route === '/import')
          assert.ok(
            (await mobile.$eval('#source-limit', (element) =>
              parseFloat(getComputedStyle(element).fontSize),
            )) >= 16,
          );
        if (route === '/review')
          assert.ok(
            (await mobile.$eval('.review-card .el-select__input', (element) =>
              parseFloat(getComputedStyle(element).fontSize),
            )) >= 16,
          );
        await assertMobileWidth(route);
      }
      active = false;
      await mobile.goto(`${base}/import`);
      await mobile.waitForSelector('#admin-password');
      assert.ok(
        (await mobile.$eval('#admin-password', (element) =>
          parseFloat(getComputedStyle(element).fontSize),
        )) >= 16,
      );
      await mobile.close();
      active = false;
      showSuppliers = false;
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

import { access, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import lighthouse from 'lighthouse';
import { askPassword, findPassword, isLocal, loginFailure } from './audit-helpers.mjs';

/** Входит в приложение и создаёт Lighthouse-отчёты для трёх страниц. */
async function main() {
  let base;
  try {
    base = new URL(process.env.AUDIT_BASE_URL || 'http://localhost:5173');
  } catch {
    throw new Error(
      'AUDIT_BASE_URL должен быть адресом приложения, например http://localhost:5173.',
    );
  }
  if (
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    base.username ||
    base.password ||
    (base.protocol !== 'https:' && !(base.protocol === 'http:' && isLocal(base)))
  )
    throw new Error('Укажите HTTPS-адрес приложения или локальный HTTP-адрес без пути.');

  console.log('Проверяем доступность приложения и API…');
  let response;
  try {
    response = await fetch(new URL('/api/auth/session', base), {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('Не удалось связаться с приложением. Проверьте адрес, запуск фронтенда и API.');
  }
  if (response.status === 404)
    throw new Error(
      'Авторизация API не настроена или API недоступен. Проверьте ADMIN_PASSWORD и запуск API.',
    );
  if (response.status !== 401)
    throw new Error('API ответил неожиданно. Проверьте запуск API и прокси /api.');

  const envPath = fileURLToPath(new URL('../../api/.env', import.meta.url));
  const found = await findPassword(base, process.env.AUDIT_PASSWORD, envPath);
  if (found?.source === 'local') console.log('Используем пароль администратора из apps/api/.env.');
  if (found?.source === 'environment')
    console.log('Используем пароль администратора из переменной окружения.');
  const password = found?.password || (await askPassword());

  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  let executablePath;
  for (const candidate of candidates) {
    try {
      await access(candidate);
      executablePath = candidate;
      break;
    } catch {}
  }
  if (!executablePath)
    throw new Error(
      'Chrome или Chromium не найден. Установите браузер или укажите путь в CHROME_PATH.',
    );
  const output = process.env.AUDIT_OUTPUT_DIR
    ? resolve(process.env.AUDIT_OUTPUT_DIR)
    : fileURLToPath(new URL('../../../lighthouse-reports/', import.meta.url));
  await mkdir(output, { recursive: true });
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: ['--remote-debugging-port=0'],
    });
  } catch {
    throw new Error('Не удалось запустить Chrome. Проверьте установленный браузер и CHROME_PATH.');
  }
  try {
    const port = Number(new URL(browser.wsEndpoint()).port);
    const page = await browser.newPage();
    console.log('Входим в служебные инструменты…');
    try {
      await page.goto(new URL('/import', base).href, { waitUntil: 'networkidle2' });
    } catch {
      throw new Error('Не удалось открыть страницу импорта. Проверьте работу приложения.');
    }
    if (new URL(page.url()).origin !== base.origin)
      throw new Error('Приложение перенаправило браузер на другой адрес. Пароль не отправлен.');
    try {
      await page.waitForSelector('#admin-password', { visible: true, timeout: 15000 });
    } catch {
      throw new Error('Не удалось открыть форму входа. Проверьте работу API и страницы /import.');
    }
    let loginStatus;
    let retryAfter;
    page.on('response', (res) => {
      const url = new URL(res.url());
      if (url.origin === base.origin && url.pathname === '/api/auth/login') {
        loginStatus = res.status();
        retryAfter = res.headers()['retry-after'];
      }
    });
    await page.type('#admin-password', password);
    await page.click('button[type="submit"]');
    try {
      await page.waitForFunction(
        () =>
          document.querySelector('h1')?.textContent?.includes('Импорт поставщиков') ||
          document.querySelector('form [role="alert"]'),
        { timeout: 15000 },
      );
    } catch {
      throw new Error('Вход не завершился за 15 секунд. Проверьте работу API и повторите попытку.');
    }
    if (await page.$('form [role="alert"]')) throw new Error(loginFailure(loginStatus, retryAfter));
    for (const [name, path, heading, label] of [
      ['home', '/', 'Нужный продукт', 'главную страницу'],
      ['import', '/import', 'Импорт поставщиков', 'страницу импорта'],
      ['review', '/review', 'Проверка поставщиков', 'страницу ручной проверки'],
    ]) {
      console.log(`Проверяем ${label}…`);
      try {
        await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2' });
      } catch {
        throw new Error(`Не удалось открыть ${path}. Проверьте соединение с приложением.`);
      }
      if (new URL(page.url()).origin !== base.origin)
        throw new Error(`Страница ${path} перенаправила браузер на другой адрес.`);
      const title = await page.$eval('h1', (el) => el.textContent || '').catch(() => '');
      if (!title.includes(heading))
        throw new Error(`Страница ${path} не открылась после входа. Проверьте сессию и API.`);
      let result;
      try {
        result = await lighthouse(new URL(path, base).href, {
          port,
          output: 'html',
          logLevel: 'error',
          disableStorageReset: true,
          onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        });
      } catch {
        throw new Error(
          `Не удалось завершить проверку ${path}. Проверьте соединение и повторите попытку.`,
        );
      }
      if (!result || result.lhr.runtimeError)
        throw new Error(
          `Lighthouse не завершил проверку ${path}. Проверьте соединение и повторите попытку.`,
        );
      await writeFile(join(output, `${name}.html`), result.report);
    }
    console.log(`Готово. Отчёты сохранены в ${output}`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(`Ошибка: ${error instanceof Error ? error.message : 'проверка не выполнена.'}`);
  process.exitCode = 1;
});

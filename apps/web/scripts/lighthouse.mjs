import { access, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import lighthouse from 'lighthouse';

const base = new URL(process.env.AUDIT_BASE_URL || 'http://localhost:5173');
if (base.pathname !== '/' || base.search || base.hash || base.username || base.password || (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))) throw new Error('AUDIT_BASE_URL должен быть HTTPS-адресом приложения или локальным HTTP без пути');
const password = process.env.AUDIT_PASSWORD;
if (!password) throw new Error('Задайте AUDIT_PASSWORD через переменную окружения');
const candidates = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
let executablePath;
for (const candidate of candidates) { try { await access(candidate); executablePath = candidate; break; } catch {} }
if (!executablePath) throw new Error('Браузер Chrome/Chromium не найден; укажите CHROME_PATH');
const output = resolve(process.env.AUDIT_OUTPUT_DIR || '../../lighthouse-reports');
await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--remote-debugging-port=0'] });
try {
  const port = Number(new URL(browser.wsEndpoint()).port);
  const page = await browser.newPage();
  await page.goto(new URL('/import', base).href, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#admin-password', { visible: true });
  await page.type('#admin-password', password);
  await page.click('button[type="submit"]');
  try {
    await page.waitForFunction(() => document.querySelector('h1')?.textContent?.includes('Импорт поставщиков') || document.querySelector('form [role="alert"]'), { timeout: 15000 });
  } catch {
    throw new Error('Не удалось дождаться входа за 15 секунд. Проверьте работу API и интерфейса и повторите попытку.');
  }
  const loginError = await page.$eval('form [role="alert"]', el => el.textContent?.trim() || '').catch(() => '');
  if (loginError) throw new Error(`Не удалось войти: ${loginError}. Проверьте AUDIT_PASSWORD и настройки API.`);
  for (const [name, path, heading] of [['home', '/', 'Нужный продукт'], ['import', '/import', 'Импорт поставщиков'], ['review', '/review', 'Проверка поставщиков']]) {
    await page.goto(new URL(path, base).href, { waitUntil: 'networkidle2' });
    const title = await page.$eval('h1', el => el.textContent || '');
    if (!title.includes(heading)) throw new Error(`Страница ${path} не открылась после входа`);
    const result = await lighthouse(new URL(path, base).href, { port, output: 'html', logLevel: 'error', disableStorageReset: true, onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] });
    if (!result || result.lhr.runtimeError) throw new Error(`Lighthouse не завершил проверку ${path}: ${result?.lhr.runtimeError?.message || 'нет результата'}`);
    const file = join(output, `${name}.html`);
    await writeFile(file, result.report);
    console.log(`${path}: ${file}`);
  }
} finally { await browser.close(); }

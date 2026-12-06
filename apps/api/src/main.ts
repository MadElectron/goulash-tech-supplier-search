import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolve } from 'node:path';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './shared/api-exception.filter';

/** Настраивает и запускает API, проверяя параметры авторизации и разрешённые источники. */
async function bootstrap() {
  if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 16)
    throw new Error('ADMIN_PASSWORD должен содержать не менее 16 символов');
  if (process.env.ADMIN_PASSWORD && !process.env.APP_ORIGIN)
    throw new Error('Для входа задайте APP_ORIGIN');
  if (process.env.ADMIN_PASSWORD && process.env.APP_ORIGIN) {
    let origin: URL;
    try {
      origin = new URL(process.env.APP_ORIGIN);
    } catch {
      throw new Error('APP_ORIGIN должен быть адресом приложения');
    }
    if (origin.origin !== process.env.APP_ORIGIN || !['http:', 'https:'].includes(origin.protocol))
      throw new Error('APP_ORIGIN указывается без пути и завершающего слеша');
    if (
      origin.protocol === 'http:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    )
      throw new Error('HTTP разрешён только для локальной разработки');
    if (origin.protocol === 'https:' && process.env.AUTH_COOKIE_SECURE !== 'true')
      throw new Error('Для HTTPS задайте AUTH_COOKIE_SECURE=true');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ADMIN_PASSWORD &&
    (process.env.AUTH_COOKIE_SECURE !== 'true' || !process.env.APP_ORIGIN?.startsWith('https://'))
  )
    throw new Error('Публичная авторизация требует HTTPS и AUTH_COOKIE_SECURE=true');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  if (process.env.SERVE_WEB === 'true') {
    const webRoot = resolve(process.cwd(), '../web/dist');
    app.useStaticAssets(webRoot, { index: false });
    app.use(
      (
        req: { method: string; path: string },
        res: { sendFile: (path: string) => void },
        next: () => void,
      ) => {
        if (
          (req.method === 'GET' || req.method === 'HEAD') &&
          ['/', '/import', '/review', '/hidden'].includes(req.path)
        ) {
          res.sendFile(resolve(webRoot, 'index.html'));
          return;
        }
        next();
      },
    );
  }
  const origins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  for (const origin of origins) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error(`Некорректный CORS origin: ${origin}`);
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin)
      throw new Error(`Укажите CORS origin без пути и завершающего слеша: ${origin}`);
  }
  if (origins.length) app.enableCors({ origin: origins });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3000), process.env.HOST || '127.0.0.1');
}

bootstrap().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

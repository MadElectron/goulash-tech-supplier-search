import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './shared/api-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const origins = (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  for (const origin of origins) {
    let url: URL;
    try { url = new URL(origin); } catch { throw new Error(`Некорректный CORS origin: ${origin}`); }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) throw new Error(`Укажите CORS origin без пути и завершающего слеша: ${origin}`);
  }
  if (origins.length) app.enableCors({ origin: origins });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3000), process.env.ENABLE_LOCAL_REVIEW === 'true' ? '127.0.0.1' : '0.0.0.0');
}

bootstrap().catch(error => { console.error(error); process.exitCode = 1; });

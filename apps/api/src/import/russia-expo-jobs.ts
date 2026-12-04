import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { fetchCatalog } from './fetch-catalog';
import { importCatalog } from './russia-expo';

type Report = Awaited<ReturnType<typeof importCatalog>>;
export type ImportJob = {
  id: string;
  status: 'running' | 'completed' | 'failed';
  stage: 'fetching' | 'importing' | null;
  limit: number;
  startedAt: string;
  finishedAt: string | null;
  report: Report | null;
  error: string | null;
};

// Jobs live only in this process; importing itself remains in the existing importer.
export class RussiaExpoJobs {
  private job: ImportJob | null = null;
  /** Получает функции загрузки каталога и импорта для фонового задания. */
  constructor(
    private readonly download: () => Promise<string>,
    private readonly runImport: (catalog: unknown, limit: number) => Promise<Report>,
  ) {}
  /** Возвращает последний запуск сбора из памяти процесса. */
  current() {
    return this.job;
  }
  /** Создаёт фоновый запуск, отклоняя параллельный сбор в том же процессе. */
  start(limit: number) {
    if (this.job?.status === 'running') throw new ConflictException('Сбор уже выполняется');
    const job: ImportJob = {
      id: randomUUID(),
      status: 'running',
      stage: 'fetching',
      limit,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      report: null,
      error: null,
    };
    this.job = job;
    void this.execute(job);
    return job;
  }
  /** Получает каталог, запускает импорт и сохраняет итог или ошибку задания. */
  private async execute(job: ImportJob) {
    try {
      const raw = await this.download();
      const catalog: unknown = JSON.parse(raw);
      job.stage = 'importing';
      job.report = await this.runImport(catalog, job.limit);
      job.status = 'completed';
    } catch (error) {
      console.error('Ошибка сбора Russia Expo:', error);
      job.status = 'failed';
      job.error = 'Не удалось получить или обработать каталог. Проверьте соединение и журнал API.';
    } finally {
      job.stage = null;
      job.finishedAt = new Date().toISOString();
    }
  }
}

@Injectable()
export class RussiaExpoJobsService extends RussiaExpoJobs {
  /** Подключает реальный источник Russia Expo и базу к сервису заданий. */
  constructor(@Inject(PrismaService) prisma: PrismaService) {
    super(
      () => fetchCatalog('https://russiaexpo.org/api/catalog.json'),
      (catalog, limit) => importCatalog(prisma, catalog, limit),
    );
  }
}

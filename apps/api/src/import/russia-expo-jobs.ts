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
  constructor(
    private readonly download: () => Promise<string>,
    private readonly runImport: (catalog: unknown, limit: number) => Promise<Report>,
  ) {}
  current() {
    return this.job;
  }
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
  constructor(@Inject(PrismaService) prisma: PrismaService) {
    super(
      () => fetchCatalog('https://russiaexpo.org/api/catalog.json'),
      (catalog, limit) => importCatalog(prisma, catalog, limit),
    );
  }
}

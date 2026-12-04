import { UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  PayloadTooLargeException,
  Post,
  Req,
} from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { parseSupplierCsv } from './csv-validate';
import { processCsv } from './csv-import';

const limit = 5 * 1024 * 1024;
@UseGuards(AuthGuard)
@Controller('csv')
export class CsvController {
  /** Подключает базу для предпросмотра и импорта CSV. */
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  /** Отдаёт CSV-шаблон для заполнения. */
  @Get('template')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="suppliers-template.csv"')
  async template() {
    return readFile(join(process.cwd(), 'prisma/suppliers-template.csv'), 'utf8');
  }
  /** Проверяет присланный CSV без сохранения данных. */
  @Post('preview') async preview(@Req() req: IncomingMessage) {
    return this.run(req, false);
  }
  /** Проверяет присланный CSV и сохраняет допустимые записи. */
  @Post('import') async import(@Req() req: IncomingMessage) {
    return this.run(req, true);
  }
  /** Читает ограниченный по размеру поток CSV и запускает выбранный режим обработки. */
  private async run(req: IncomingMessage, apply: boolean) {
    if (
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/octet-stream'
    )
      throw new BadRequestException('Ожидается CSV-файл');
    if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')
      throw new BadRequestException('Сжатые файлы не поддерживаются');
    if (Number(req.headers['content-length'] || 0) > limit)
      throw new PayloadTooLargeException('Размер файла превышает 5 МиБ');
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > limit) throw new PayloadTooLargeException('Размер файла превышает 5 МиБ');
      chunks.push(bytes);
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    } catch {
      throw new BadRequestException('Файл должен быть в кодировке UTF-8');
    }
    try {
      parseSupplierCsv(text);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Некорректный CSV');
    }
    return processCsv(this.prisma, text, apply);
  }
}

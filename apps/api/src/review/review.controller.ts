import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { importCatalog } from '../import/russia-expo';

@Controller('reviews')
export class ReviewController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  private enabled() { if (process.env.ENABLE_LOCAL_REVIEW !== 'true') throw new NotFoundException(); }
  @Get() async list() {
    this.enabled();
    return { items: await this.prisma.importReview.findMany({ where: { status: 'PENDING' }, orderBy: [{ observedAt: 'asc' }, { id: 'asc' }] }) };
  }
  @Post(':id/decision') async decide(@Param('id') id: string, @Body() body: unknown) {
    this.enabled();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Укажите решение');
    const data = body as Record<string, unknown>;
    if (!['approve', 'reject'].includes(String(data.decision)) || Object.keys(data).some(key => !['decision', 'category'].includes(key))) throw new BadRequestException('Некорректное решение');
    if (data.decision === 'approve' && (typeof data.category !== 'string' || !data.category.trim())) throw new BadRequestException('Выберите категорию');
    if (data.decision === 'reject' && 'category' in data) throw new BadRequestException('Категория не нужна при отклонении');
    const review = await this.prisma.importReview.findUnique({ where: { id } });
    if (!review) throw new NotFoundException('Запись не найдена');
    if (review.status !== 'PENDING') throw new ConflictException('Запись уже обработана');
    if (review.sourceName !== 'Russia Expo') throw new BadRequestException('Источник пока не поддерживается');
    if (data.decision === 'approve') {
      const category = await this.prisma.category.findUnique({ where: { slug: data.category as string } });
      if (!category) throw new BadRequestException('Неизвестная категория');
      const report = await importCatalog(this.prisma, { companies: [review.rawData] }, 1, { reviewId: id, slug: category.slug });
      if (!report.created && !report.updated) throw new ConflictException(report.errors[0] || 'Не удалось сохранить запись');
    } else {
      await this.prisma.$transaction(async tx => {
        const source = await tx.sourceRecord.findFirst({ where: { sourceName: review.sourceName, sourceUrl: review.sourceUrl }, include: { supplier: { include: { offers: true } } } });
        if (source) {
          if (source.supplier.sourceName !== review.sourceName || source.supplier.sourceUrl !== review.sourceUrl || source.supplier.offers.length !== 1) throw new ConflictException('Поставщик связан с другими данными; требуется ручное изменение');
          await tx.supplier.update({ where: { id: source.supplierId }, data: { isActive: false } });
        }
        const result = await tx.importReview.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', decidedAt: new Date() } });
        if (result.count !== 1) throw new ConflictException('Запись уже обработана');
      });
    }
    return { status: data.decision === 'approve' ? 'APPROVED' : 'REJECTED' };
  }
}

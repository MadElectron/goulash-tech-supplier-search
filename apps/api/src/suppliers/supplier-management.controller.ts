import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { parseSearchQuery } from './search-query';

@UseGuards(AuthGuard)
@Controller('supplier-management')
export class SupplierManagementController {
  /** Подключает базу для управления видимостью. */
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Возвращает страницу скрытых вручную активных поставщиков. */
  @Get('hidden') async hidden(@Query() query: Record<string, unknown>) {
    if (Object.keys(query).some((key) => !['page', 'limit'].includes(key)))
      throw new BadRequestException('Неизвестный параметр');
    const { page, limit } = parseSearchQuery(query);
    const where = { isActive: true, hiddenAt: { not: null } };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.supplier.count({ where }),
      this.prisma.supplier.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: { id: true, name: true, city: true, hiddenAt: true },
      }),
    ]);
    return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  /** Скрывает поставщика вручную или возвращает его в каталог без удаления данных. */
  @Post(':id/visibility') async visibility(@Param('id') id: string, @Body() body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      typeof (body as { hidden?: unknown }).hidden !== 'boolean'
    )
      throw new BadRequestException('Укажите hidden: true или false');
    const hidden = (body as { hidden: boolean }).hidden;
    const updated = await this.prisma.supplier.updateMany({
      where: { id, isActive: true },
      data: { hiddenAt: hidden ? new Date() : null },
    });
    if (!updated.count) throw new NotFoundException('Поставщик не найден');
    return { id, hidden };
  }
}

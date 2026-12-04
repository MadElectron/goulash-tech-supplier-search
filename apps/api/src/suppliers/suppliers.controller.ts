import { BadRequestException, Controller, Get, Header, Inject, Query } from '@nestjs/common';
import { SuppliersService } from './suppliers.service';
import { parseSearchQuery } from './search-query';

@Controller('suppliers')
export class SuppliersController {
  constructor(@Inject(SuppliersService) private readonly service: SuppliersService) {}
  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="suppliers.csv"')
  export(@Query() query: Record<string, unknown>) {
    if ('page' in query || 'limit' in query)
      throw new BadRequestException(
        'Выгрузка включает все страницы; параметры page и limit не поддерживаются',
      );
    return this.service.exportCsv(parseSearchQuery(query));
  }
  @Get() search(@Query() query: Record<string, unknown>) {
    return this.service.search(parseSearchQuery(query));
  }
}
@Controller('categories')
export class CategoriesController {
  constructor(@Inject(SuppliersService) private readonly service: SuppliersService) {}
  @Get() list(@Query() query: Record<string, unknown>) {
    this.noParams(query);
    return this.service.categories();
  }
  private noParams(query: Record<string, unknown>) {
    if (Object.keys(query).length)
      parseSearchQuery(
        Object.fromEntries(Object.keys(query).map((key) => [`unexpected:${key}`, query[key]])),
      );
  }
}
@Controller('regions')
export class RegionsController {
  constructor(@Inject(SuppliersService) private readonly service: SuppliersService) {}
  @Get() list(@Query() query: Record<string, unknown>) {
    if (Object.keys(query).length)
      parseSearchQuery(
        Object.fromEntries(Object.keys(query).map((key) => [`unexpected:${key}`, query[key]])),
      );
    return this.service.regions();
  }
}

import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { SuppliersController, CategoriesController, RegionsController } from './suppliers/suppliers.controller';
import { SuppliersService } from './suppliers/suppliers.service';

@Module({ imports: [PrismaModule], controllers: [SuppliersController, CategoriesController, RegionsController], providers: [SuppliersService] })
export class AppModule {}

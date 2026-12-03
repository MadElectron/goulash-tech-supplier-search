import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { SuppliersController, CategoriesController, RegionsController } from './suppliers/suppliers.controller';
import { SuppliersService } from './suppliers/suppliers.service';
import { ReviewController } from './review/review.controller';

@Module({ imports: [PrismaModule], controllers: [SuppliersController, CategoriesController, RegionsController, ReviewController], providers: [SuppliersService] })
export class AppModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { SuppliersController, CategoriesController, RegionsController } from './suppliers/suppliers.controller';
import { SuppliersService } from './suppliers/suppliers.service';
import { ReviewController } from './review/review.controller';
import { CsvController } from './import/csv.controller';
import { CsvReviewController } from './review/csv-review.controller';
import { RussiaExpoController } from './import/russia-expo.controller';
import { RussiaExpoJobsService } from './import/russia-expo-jobs';

@Module({ imports: [PrismaModule], controllers: [SuppliersController, CategoriesController, RegionsController, ReviewController, CsvController, CsvReviewController, RussiaExpoController], providers: [SuppliersService, RussiaExpoJobsService] })
export class AppModule {}

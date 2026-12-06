import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import {
  SuppliersController,
  CategoriesController,
  RegionsController,
} from './suppliers/suppliers.controller';
import { SuppliersService } from './suppliers/suppliers.service';
import { ReviewController } from './review/review.controller';
import { CsvController } from './import/csv.controller';
import { CsvReviewController } from './review/csv-review.controller';
import { RussiaExpoController } from './import/russia-expo.controller';
import { RussiaExpoJobsService } from './import/russia-expo-jobs';
import { AuthService } from './auth/auth.service';
import { AuthGuard } from './auth/auth.guard';
import { AuthController } from './auth/auth.controller';
import { SupplierManagementController } from './suppliers/supplier-management.controller';

@Module({
  imports: [PrismaModule],
  controllers: [
    SuppliersController,
    SupplierManagementController,
    CategoriesController,
    RegionsController,
    ReviewController,
    CsvController,
    CsvReviewController,
    RussiaExpoController,
    AuthController,
  ],
  providers: [SuppliersService, RussiaExpoJobsService, AuthService, AuthGuard],
})
export class AppModule {}

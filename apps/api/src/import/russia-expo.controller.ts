import { UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { BadRequestException, Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { RussiaExpoJobsService } from './russia-expo-jobs';

@UseGuards(AuthGuard)
@Controller('russia-expo')
export class RussiaExpoController {
  /** Подключает сервис фонового сбора Russia Expo. */
  constructor(@Inject(RussiaExpoJobsService) private readonly jobs: RussiaExpoJobsService) {}
  /** Возвращает состояние последнего запуска сбора. */
  @Get('job') current() {
    return { job: this.jobs.current() };
  }
  /** Проверяет лимит и запускает фоновый сбор Russia Expo. */
  @Post('job') start(@Body() body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      !('limit' in body) ||
      !Number.isInteger(body.limit) ||
      (body.limit as number) < 1 ||
      (body.limit as number) > 1000
    )
      throw new BadRequestException('Укажите целый лимит от 1 до 1000');
    return { job: this.jobs.start(body.limit as number) };
  }
}

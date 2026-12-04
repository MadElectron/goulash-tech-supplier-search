import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Post } from '@nestjs/common';
import { RussiaExpoJobsService } from './russia-expo-jobs';

@Controller('russia-expo')
export class RussiaExpoController {
  constructor(@Inject(RussiaExpoJobsService) private readonly jobs: RussiaExpoJobsService) {}
  private enabled() { if (process.env.ENABLE_LOCAL_REVIEW !== 'true') throw new NotFoundException(); }
  @Get('job') current() { this.enabled(); return { job: this.jobs.current() }; }
  @Post('job') start(@Body() body: unknown) {
    this.enabled();
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || !('limit' in body) || !Number.isInteger(body.limit) || (body.limit as number) < 1 || (body.limit as number) > 1000) throw new BadRequestException('Укажите целый лимит от 1 до 1000');
    return { job: this.jobs.start(body.limit as number) };
  }
}

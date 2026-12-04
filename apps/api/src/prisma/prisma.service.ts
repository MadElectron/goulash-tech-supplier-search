import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
    const schema = new URL(process.env.DATABASE_URL).searchParams.get('schema') ?? 'public';
    super({
      adapter: new PrismaPg(
        { connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 },
        { schema },
      ),
    });
  }
  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

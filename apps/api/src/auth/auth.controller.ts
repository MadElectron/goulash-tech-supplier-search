import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthService } from './auth.service';
import { AuthGuard } from './auth.guard';

// Per-process throttle: suitable for one demo instance, not a distributed deployment.
const attempts = new Map<string, { count: number; until: number }>();
@Controller('auth')
export class AuthController {
  /** Подключает сервис авторизации. */
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}
  /** Проверяет пароль и выдаёт cookie сессии с ограничением попыток входа. */
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
    @Body() body: unknown,
  ) {
    this.auth.enabled();
    const origin = req.headers.origin;
    if (origin && origin !== process.env.APP_ORIGIN)
      throw new ForbiddenException('Недопустимый источник запроса');
    if (
      req.headers['content-type']?.split(';')[0] !== 'application/json' ||
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      !('password' in body) ||
      typeof body.password !== 'string'
    )
      throw new BadRequestException('Укажите пароль');
    const now = Date.now();
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
    const key = req.socket.remoteAddress || 'unknown';
    const entry = attempts.get(key);
    if (entry && entry.count >= 5) {
      res.statusCode = 429;
      res.setHeader('Retry-After', String(Math.ceil((entry.until - now) / 1000)));
      return {
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Слишком много попыток. Попробуйте позже.',
          details: [],
        },
      };
    }
    try {
      const session = await this.auth.login(body.password);
      attempts.delete(key);
      res.setHeader('Set-Cookie', this.auth.cookie(session.token, this.auth.maxAge));
      return { authenticated: true };
    } catch (error) {
      attempts.set(key, {
        count: (entry?.count || 0) + 1,
        until: entry?.until || now + 15 * 60 * 1000,
      });
      throw error;
    }
  }
  /** Возвращает состояние действующей сессии и CSRF-токен. */
  @Get('session')
  @Header('Cache-Control', 'no-store')
  async session(@Req() req: IncomingMessage) {
    return { authenticated: true, ...(await this.auth.session(req)) };
  }
  /** Удаляет текущую сессию и очищает её cookie. */
  @Post('logout')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @Header('Cache-Control', 'no-store')
  async logout(@Req() req: IncomingMessage, @Res({ passthrough: true }) res: ServerResponse) {
    await this.auth.logout(req);
    res.setHeader('Set-Cookie', this.auth.cookie('', 0));
    return { authenticated: false };
  }
}

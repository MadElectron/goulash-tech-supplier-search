import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthService } from './auth.service';

@Injectable()
export class AuthGuard implements CanActivate {
  /** Подключает сервис проверки сессий. */
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}
  /** Проверяет сессию и CSRF-токен для запросов, изменяющих данные. */
  async canActivate(context: ExecutionContext) {
    context.switchToHttp().getResponse<ServerResponse>().setHeader('Cache-Control', 'no-store');
    const req = context.switchToHttp().getRequest<IncomingMessage>();
    const session = await this.auth.session(req);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method || '')) {
      const csrf = req.headers['x-csrf-token'];
      if (
        typeof csrf !== 'string' ||
        !/^[a-f0-9]{64}$/.test(csrf) ||
        !timingSafeEqual(Buffer.from(csrf, 'hex'), Buffer.from(session.csrfToken, 'hex'))
      )
        throw new ForbiddenException('Не удалось проверить запрос');
    }
    return true;
  }
}

import { Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { PrismaService } from '../prisma/prisma.service';

/** Вычисляет SHA-256 строки для хранения и сравнения. */
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const lifetime = 8 * 60 * 60 * 1000;
const cookieName = 'goulash_session';
/** Извлекает единственный корректный токен сессии из cookie запроса. */
export function cookieToken(req: IncomingMessage) {
  const parts = (req.headers.cookie || '').split(';').map((part) => part.trim());
  const values = parts.filter((part) => part.startsWith(`${cookieName}=`));
  const token = values.length === 1 ? values[0].slice(cookieName.length + 1) : '';
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}
@Injectable()
export class AuthService {
  /** Подключает базу для хранения сессий администратора. */
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  /** Возвращает настроенный пароль или отключает служебный доступ при отсутствии настройки. */
  private password() {
    const value = process.env.ADMIN_PASSWORD;
    if (!value || value.length < 16) throw new NotFoundException();
    return value;
  }
  /** Проверяет, что пароль администратора настроен. */
  enabled() {
    this.password();
  }
  /** Сверяет пароль и создаёт ограниченную по времени сессию. */
  async login(password: unknown) {
    const configured = this.password();
    const candidate = typeof password === 'string' && password.length <= 512 ? password : '';
    if (!timingSafeEqual(Buffer.from(hash(candidate), 'hex'), Buffer.from(hash(configured), 'hex')))
      throw new UnauthorizedException('Неверный пароль');
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + lifetime);
    // В базе храним хеш токена; смена пароля делает прежние сессии недействительными.
    await this.prisma.$transaction([
      this.prisma.adminSession.deleteMany({
        where: {
          OR: [{ expiresAt: { lte: new Date() } }, { credentialHash: { not: hash(configured) } }],
        },
      }),
      this.prisma.adminSession.create({
        data: { tokenHash: hash(token), credentialHash: hash(configured), expiresAt },
      }),
    ]);
    return { token, expiresAt };
  }
  /** Проверяет cookie и возвращает срок действия сессии и CSRF-токен. */
  async session(req: IncomingMessage) {
    const configured = this.password();
    const token = cookieToken(req);
    if (!token) throw new UnauthorizedException('Войдите для доступа к инструментам');
    const session = await this.prisma.adminSession.findFirst({
      where: {
        tokenHash: hash(token),
        credentialHash: hash(configured),
        expiresAt: { gt: new Date() },
      },
    });
    if (!session) throw new UnauthorizedException('Сессия истекла. Войдите снова');
    // CSRF-токен вычисляется из токена сессии и передаётся только вошедшему пользователю.
    return {
      csrfToken: createHmac('sha256', token).update('goulash-csrf-v1').digest('hex'),
      expiresAt: session.expiresAt,
    };
  }
  /** Удаляет серверную сессию, соответствующую cookie. */
  async logout(req: IncomingMessage) {
    const token = cookieToken(req);
    if (token) await this.prisma.adminSession.deleteMany({ where: { tokenHash: hash(token) } });
  }
  /** Формирует cookie сессии с параметрами защиты и указанным временем жизни. */
  cookie(token: string, maxAge: number) {
    return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${process.env.AUTH_COOKIE_SECURE === 'true' ? '; Secure' : ''}`;
  }
  /** Возвращает время жизни cookie в секундах. */
  get maxAge() {
    return lifetime / 1000;
  }
}

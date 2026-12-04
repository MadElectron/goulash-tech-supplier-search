import { BadRequestException } from '@nestjs/common';

type Cursor = { observedAt: Date; id: string };
/**
 * Проверяет размер страницы и декодирует курсор очереди проверки.
 * @param query Параметры limit и cursor HTTP-запроса.
 * @returns Проверенный размер страницы и, при наличии, декодированную позицию.
 * @throws При неизвестных или некорректных параметрах.
 */
export function parseReviewPage(query: Record<string, unknown>): {
  limit: number;
  cursor?: Cursor;
} {
  /** Прерывает обработку при некорректных параметрах страницы очереди. */
  const fail = () => {
    throw new BadRequestException({
      error: { code: 'VALIDATION_ERROR', message: 'Некорректные параметры запроса', details: [] },
    });
  };
  if (Object.keys(query).some((key) => !['limit', 'cursor'].includes(key))) return fail();
  const value = query.limit;
  if (
    value !== undefined &&
    (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > 50)
  )
    return fail();
  const limit = value === undefined ? 10 : Number(value);
  if (query.cursor === undefined) return { limit };
  const encoded = query.cursor;
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(encoded)) return fail();
  try {
    const raw: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail();
    const { time, id } = raw as Record<string, unknown>;
    if (typeof id !== 'string' || !id || id.length > 128 || typeof time !== 'string') return fail();
    const observedAt = new Date(time);
    if (Number.isNaN(observedAt.getTime()) || observedAt.toISOString() !== time) return fail();
    return { limit, cursor: { observedAt, id } };
  } catch {
    return fail();
  }
}
/** Создаёт фильтр ожидающих записей после указанного курсора. */
export function reviewWhere(cursor?: Cursor) {
  // Пара времени и ID задаёт устойчивый порядок даже после удаления последней карточки страницы.
  return {
    status: 'PENDING' as const,
    ...(cursor
      ? {
          OR: [
            { observedAt: { gt: cursor.observedAt } },
            { observedAt: cursor.observedAt, id: { gt: cursor.id } },
          ],
        }
      : {}),
  };
}
/** Кодирует позицию последней записи, если существует следующая страница. */
export function reviewNextCursor<T extends { id: string; observedAt: Date }>(
  rows: T[],
  limit: number,
) {
  if (rows.length <= limit) return null;
  const last = rows[limit - 1];
  return Buffer.from(JSON.stringify({ time: last.observedAt.toISOString(), id: last.id })).toString(
    'base64url',
  );
}

import { BadRequestException } from '@nestjs/common';

export type SearchQuery = {
  category?: string;
  regionId?: string;
  page: number;
  limit: number;
  hasContacts: boolean;
  hasPrice: boolean;
  hasDelivery: boolean;
  hasDocuments: boolean;
};
/**
 * Проверяет параметры поиска и возвращает нормализованные фильтры и пагинацию.
 * @param query Параметры HTTP-запроса.
 * @returns Проверенные фильтры и параметры пагинации.
 * @throws При некорректном или неизвестном параметре.
 */
export function parseSearchQuery(query: Record<string, unknown>): SearchQuery {
  const details: { field: string; message: string }[] = [];
  const allowed = new Set([
    'category',
    'regionId',
    'page',
    'limit',
    'hasContacts',
    'hasPrice',
    'hasDelivery',
    'hasDocuments',
  ]);
  for (const key of Object.keys(query))
    if (!allowed.has(key)) details.push({ field: key, message: 'Неизвестный параметр' });
  /** Проверяет необязательный непустой строковый параметр фильтра. */
  function optionalString(key: string) {
    const value = query[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !value.trim() || value.length > 200) {
      details.push({ field: key, message: 'Ожидается непустая строка длиной до 200 символов' });
      return undefined;
    }
    return value.trim();
  }
  /** Проверяет ограниченное положительное число или возвращает значение по умолчанию. */
  function positiveInteger(key: string, fallback: number, max: number) {
    const value = query[key];
    if (value === undefined) return fallback;
    if (
      typeof value !== 'string' ||
      !/^[1-9]\d*$/.test(value) ||
      !Number.isSafeInteger(Number(value)) ||
      Number(value) > max
    ) {
      details.push({ field: key, message: `Ожидается целое число от 1 до ${max}` });
      return fallback;
    }
    return Number(value);
  }
  /** Проверяет логический параметр фильтра. */
  function optionalBoolean(key: string) {
    const value = query[key];
    if (value === undefined || value === 'false') return false;
    if (value === 'true') return true;
    details.push({ field: key, message: 'Ожидается true или false' });
    return false;
  }
  const hasContacts = optionalBoolean('hasContacts');
  const hasPrice = optionalBoolean('hasPrice');
  const hasDelivery = optionalBoolean('hasDelivery');
  const hasDocuments = optionalBoolean('hasDocuments');
  const category = optionalString('category');
  const regionId = optionalString('regionId');
  const page = positiveInteger('page', 1, 1000000);
  const limit = positiveInteger('limit', 20, 100);
  if (details.length)
    throw new BadRequestException({
      error: { code: 'VALIDATION_ERROR', message: 'Некорректные параметры запроса', details },
    });
  return { category, regionId, page, limit, hasContacts, hasPrice, hasDelivery, hasDocuments };
}

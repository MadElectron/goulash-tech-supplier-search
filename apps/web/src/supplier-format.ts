import type { Contact, Supplier } from './types';

export const typeLabels: Record<string, string> = {
  UNKNOWN: 'Тип не указан',
  MANUFACTURER: 'Производитель',
  DISTRIBUTOR: 'Дистрибьютор',
  WHOLESALER: 'Оптовик',
  FARM: 'Ферма',
};
const statusLabels = {
  DECLARED: 'Заявлены · не подтверждены',
  UNVERIFIED: 'Не проверено',
  VERIFIED: 'Статус карточки проверен',
};
/** Формирует краткое описание количества и статуса документов поставщика. */
export function documents(supplier: Supplier) {
  return supplier.certificates.count
    ? `${supplier.certificates.count} · ${statusLabels[supplier.certificates.status]}`
    : 'Нет данных о документах';
}
/** Возвращает безопасную HTTP(S)-ссылку или null для недопустимого значения. */
export function safeWeb(value: string | null) {
  try {
    const url = new URL(value || '');
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
/** Создаёт безопасную ссылку для поддерживаемого типа контакта. */
export function contactLink(contact: Contact) {
  if (contact.type === 'PHONE' && /^\+?[\d\s()\-]+$/.test(contact.value))
    return `tel:${contact.value.replace(/[\s()\-]/g, '')}`;
  if (contact.type === 'EMAIL' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.value))
    return `mailto:${contact.value}`;
  if (contact.type === 'WEBSITE') return safeWeb(contact.value);
  if (contact.type === 'TELEGRAM' && /^@[a-zA-Z0-9_]{5,32}$/.test(contact.value))
    return `https://t.me/${contact.value.slice(1)}`;
  return contact.type === 'TELEGRAM' ? safeWeb(contact.value) : null;
}
/** Форматирует числовую строку по русской локали с не более чем двумя знаками после запятой. */
export function number(value: string) {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value));
}
/** Проверяет, относится ли поставщик к демонстрационному набору. */
export function isDemo(supplier: Supplier) {
  return supplier.source.name === 'Демонстрационный набор MVP';
}

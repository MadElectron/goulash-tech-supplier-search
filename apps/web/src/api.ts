import type { Category, Region, SearchResult, SupplierFilters } from './types';

const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
/** Выполняет GET-запрос к API и возвращает разобранный JSON. */
async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${base}/api${path}`, { signal });
  if (!response.ok) throw new Error(`Ошибка сервера (${response.status})`);
  return response.json() as Promise<T>;
}
/** Загружает справочник категорий. */
export const getCategories = () => request<{ items: Category[] }>('/categories');
/** Загружает справочник регионов. */
export const getRegions = () => request<{ items: Region[] }>('/regions');
/** Добавляет к запросу выбранные фильтры наличия данных. */
function addAvailability(query: URLSearchParams, filters: SupplierFilters) {
  for (const key of ['hasContacts', 'hasPrice', 'hasDelivery', 'hasDocuments'] as const)
    if (filters[key]) query.set(key, 'true');
}
/** Загружает страницу поставщиков с выбранными фильтрами и возможностью отмены. */
export function getSuppliers(filters: SupplierFilters, signal: AbortSignal) {
  const query = new URLSearchParams({ page: String(filters.page), limit: '6' });
  if (filters.category) query.set('category', filters.category);
  if (filters.regionId) query.set('regionId', filters.regionId);
  addAvailability(query, filters);
  return request<SearchResult>(`/suppliers?${query}`, signal);
}
/** Скачивает CSV всех предложений, соответствующих выбранным фильтрам. */
export async function downloadSuppliersCsv(filters: SupplierFilters) {
  const query = new URLSearchParams();
  if (filters.category) query.set('category', filters.category);
  if (filters.regionId) query.set('regionId', filters.regionId);
  addAvailability(query, filters);
  const response = await fetch(`${base}/api/suppliers/export.csv${query.size ? `?${query}` : ''}`);
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message || 'Не удалось выгрузить файл');
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'suppliers.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

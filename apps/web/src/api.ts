import type { Category, Region, SearchResult } from './types';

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
/** Загружает страницу поставщиков с выбранными фильтрами и возможностью отмены. */
export function getSuppliers(
  filters: { category: string; regionId: string; page: number },
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ page: String(filters.page), limit: '6' });
  if (filters.category) query.set('category', filters.category);
  if (filters.regionId) query.set('regionId', filters.regionId);
  return request<SearchResult>(`/suppliers?${query}`, signal);
}
/** Скачивает CSV всех предложений, соответствующих выбранным фильтрам. */
export async function downloadSuppliersCsv(filters: { category: string; regionId: string }) {
  const query = new URLSearchParams();
  if (filters.category) query.set('category', filters.category);
  if (filters.regionId) query.set('regionId', filters.regionId);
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

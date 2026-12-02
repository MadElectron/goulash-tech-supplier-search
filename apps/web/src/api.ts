import type { Category, Region, SearchResult } from './types';

const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${base}/api${path}`, { signal });
  if (!response.ok) throw new Error(`Ошибка сервера (${response.status})`);
  return response.json() as Promise<T>;
}
export const getCategories = () => request<{ items: Category[] }>('/categories');
export const getRegions = () => request<{ items: Region[] }>('/regions');
export function getSuppliers(filters: { category: string; regionId: string; page: number }, signal: AbortSignal) {
  const query = new URLSearchParams({ page: String(filters.page), limit: '6' });
  if (filters.category) query.set('category', filters.category);
  if (filters.regionId) query.set('regionId', filters.regionId);
  return request<SearchResult>(`/suppliers?${query}`, signal);
}

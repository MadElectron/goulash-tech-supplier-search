import { ref } from 'vue';

const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
export const authenticated = ref(false);
export const logoutInProgress = ref(false);
let csrfToken = '';
/** Проверяет текущую сессию и сохраняет CSRF-токен в памяти страницы. */
export async function checkSession() {
  const response = await fetch(`${base}/api/auth/session`, { cache: 'no-store' });
  if (response.status === 401 || response.status === 404) {
    authenticated.value = false;
    csrfToken = '';
    return false;
  }
  if (!response.ok) throw new Error('Не удалось проверить вход. Проверьте соединение с сервером.');
  const data = await response.json();
  csrfToken = data.csrfToken;
  authenticated.value = true;
  return true;
}
/** Отправляет пароль и обновляет состояние авторизации после успешного входа. */
export async function login(password: string) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message || 'Не удалось войти');
  }
  await checkSession();
}
/**
 * Выполняет запрос с CSRF-токеном для изменяющих методов и обрабатывает истечение сессии.
 * @param input Адрес или объект запроса.
 * @param init Параметры запроса.
 * @returns Ответ сервера; при статусе 401 сбрасывает состояние авторизации.
 */
export async function protectedFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.method && !['GET', 'HEAD', 'OPTIONS'].includes(init.method.toUpperCase()))
    headers.set('X-CSRF-Token', csrfToken);
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401) {
    authenticated.value = false;
    csrfToken = '';
  }
  return response;
}
/** Завершает серверную сессию и очищает состояние авторизации. */
export async function logout() {
  const response = await protectedFetch(`${base}/api/auth/logout`, { method: 'POST' });
  if (!response.ok && response.status !== 401) throw new Error('Не удалось выйти');
  authenticated.value = false;
  csrfToken = '';
}

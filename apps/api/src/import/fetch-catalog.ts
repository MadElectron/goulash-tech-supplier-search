const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
/**
 * Получает каталог по URL с ограничением времени и повторами временных ошибок.
 * @param url Адрес каталога.
 * @param options Настройки таймаута, повторов и заменяемых сетевых функций.
 * @returns Текст ответа источника.
 * @throws Если источник недоступен или отвечает неподдерживаемой ошибкой.
 */
export async function fetchCatalog(
  url: string,
  options: {
    fetcher?: typeof fetch;
    attempts?: number;
    timeoutMs?: number;
    wait?: (ms: number) => Promise<unknown>;
  } = {},
): Promise<string> {
  const {
    fetcher = fetch,
    attempts = 3,
    timeoutMs = 30000,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetcher(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': 'GoulashPrototype/0.1' },
      });
      if (!response.ok) {
        if (!RETRYABLE.has(response.status) || attempt === attempts)
          throw new Error(`Источник ответил HTTP ${response.status}`);
        await response.body?.cancel();
      } else return await response.text();
    } catch (error) {
      if (
        attempt === attempts ||
        (error instanceof Error && error.message.startsWith('Источник ответил HTTP'))
      )
        throw error;
    }
    await wait(500 * 2 ** (attempt - 1));
  }
  throw new Error('Не удалось получить каталог');
}

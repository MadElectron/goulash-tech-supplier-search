import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { parse } from 'dotenv';

export function isLocal(base) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
}

// The local server password is never picked up automatically for a public URL.
export async function findPassword(base, explicit, envPath) {
  if (explicit) return { password: explicit, source: 'environment' };
  if (isLocal(base)) {
    try {
      const password = parse(await readFile(envPath)).ADMIN_PASSWORD;
      if (password) return { password, source: 'local' };
    } catch (error) {
      if (error.code !== 'ENOENT')
        throw new Error('Не удалось прочитать apps/api/.env. Проверьте права доступа.');
    }
  }
  return null;
}

export async function askPassword() {
  if (!process.stdin.isTTY)
    throw new Error(
      'Пароль администратора не найден. Для автоматического запуска задайте AUDIT_PASSWORD.',
    );
  process.stderr.write('Введите пароль администратора и нажмите Enter (символы не отображаются): ');
  const silentOutput = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const reader = createInterface({ input: process.stdin, output: silentOutput, terminal: true });
  try {
    const answer = await new Promise((resolve, reject) => {
      let answered = false;
      reader.once('SIGINT', () => {
        reader.close();
        reject(new Error('Проверка отменена.'));
      });
      reader.once('close', () => {
        if (!answered) reject(new Error('Ввод пароля отменён.'));
      });
      reader.question('', (value) => {
        answered = true;
        resolve(value);
        reader.close();
      });
    });
    if (!answer)
      throw new Error('Пароль пуст. Запустите проверку ещё раз и введите пароль администратора.');
    return answer;
  } finally {
    reader.close();
    process.stderr.write('\n');
  }
}

export function loginFailure(status, retryAfter) {
  if (status === 401)
    return 'Неверный пароль. Проверьте ADMIN_PASSWORD в apps/api/.env и перезапустите API, если меняли его.';
  if (status === 429) {
    const seconds = Number(retryAfter);
    return `Вход временно заблокирован после неудачных попыток.${Number.isFinite(seconds) && seconds > 0 ? ` Повторите через ${Math.ceil(seconds / 60)} мин.` : ' Подождите и повторите попытку.'}`;
  }
  if (status === 403)
    return 'API отклонил адрес приложения. Проверьте APP_ORIGIN в apps/api/.env и перезапустите API.';
  if (status === 404)
    return 'Авторизация на API не настроена. Задайте ADMIN_PASSWORD и перезапустите API.';
  return 'Не удалось войти. Проверьте работу API и настройки авторизации.';
}

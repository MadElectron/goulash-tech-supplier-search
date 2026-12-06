<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue';
import { ElNotification } from 'element-plus';
import { CircleCheckFilled } from '@element-plus/icons-vue';
import { authenticated, checkSession, protectedFetch } from '../auth';
import {
  collectionStartedEvent,
  collectionAnnounced,
  markCollectionAnnounced,
  pendingCollection,
  rememberCollection,
} from '../collection-tracking';

type Job = {
  id: string;
  status: 'running' | 'completed' | 'failed';
  report: null | { created: number; updated: number; skipped: number; errors: string[] };
};
const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
let notice: ReturnType<typeof ElNotification> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false,
  polling = false;
/** Показывает постоянное уведомление о работающем сборе. */
function showRunning() {
  const id = pendingCollection();
  if (!id || collectionAnnounced(id)) return;
  markCollectionAnnounced(id);
  notice?.close();
  notice = ElNotification({
    title: 'Сбор данных запущен',
    message: 'Можно перейти на другую страницу приложения.',
    type: 'info',
    duration: 0,
  });
}
/** Проверяет состояние сбора и заменяет уведомление его итогом. */
async function poll() {
  const id = pendingCollection();
  if (!id || !authenticated.value || disposed || polling) return;
  polling = true;
  try {
    const response = await protectedFetch(`${base}/api/russia-expo/job`);
    if (!response.ok) throw new Error('Не удалось получить состояние сбора');
    const { job } = (await response.json()) as { job: Job | null };
    if (disposed || !authenticated.value || pendingCollection() !== id) return;
    if (!job || job.id !== id) {
      rememberCollection(null);
      notice?.close();
      ElNotification({
        title: 'Состояние сбора недоступно',
        message:
          'Проверьте страницу импорта: после перезапуска сервера часть данных могла сохраниться.',
        type: 'warning',
        duration: 0,
      });
    } else if (job.status === 'completed' && job.report) {
      rememberCollection(null);
      notice?.close();
      const { created, updated, skipped, errors } = job.report;
      ElNotification({
        title: 'Сбор данных завершён',
        message: `Добавлено: ${created}, обновлено: ${updated}${skipped ? `, пропущено: ${skipped}` : ''}. Подробности — на странице импорта.`,
        icon: CircleCheckFilled,
        customClass:
          skipped || errors.length ? 'collection-finished-warning' : 'collection-finished-success',
        duration: 6000,
      });
    } else if (job.status === 'failed') {
      rememberCollection(null);
      notice?.close();
      ElNotification({
        title: 'Не удалось завершить сбор',
        message: 'Подробности — на странице импорта.',
        type: 'error',
        duration: 0,
      });
    }
  } catch {
    /* The task may still run; retry when the connection returns. */
  } finally {
    polling = false;
    if (!disposed && authenticated.value && pendingCollection()) timer = setTimeout(poll, 2000);
  }
}
/** Показывает уведомление и начинает отслеживать только что запущенный сбор. */
function started() {
  clearTimeout(timer);
  showRunning();
  void poll();
}
/** Восстанавливает сессию для отслеживания сбора после перехода на другую страницу. */
async function restoreSession() {
  try {
    await checkSession();
  } catch {
    if (!disposed && pendingCollection()) timer = setTimeout(restoreSession, 5000);
  }
}
const stopWatch = watch(authenticated, (value) => {
  if (value && pendingCollection()) {
    showRunning();
    void poll();
  } else if (!value) {
    clearTimeout(timer);
    notice?.close();
  }
});
onMounted(() => {
  window.addEventListener(collectionStartedEvent, started);
  if (pendingCollection()) {
    if (authenticated.value) {
      showRunning();
      void poll();
    } else void restoreSession();
  }
});
onUnmounted(() => {
  disposed = true;
  clearTimeout(timer);
  notice?.close();
  stopWatch();
  window.removeEventListener(collectionStartedEvent, started);
});
</script>
<template></template>

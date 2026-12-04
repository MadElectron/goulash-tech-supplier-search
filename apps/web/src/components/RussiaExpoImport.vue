<script setup lang="ts">
import { protectedFetch } from "../auth";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { ElButton, ElInputNumber, ElNotification } from "element-plus";
import { CircleCheckFilled } from "@element-plus/icons-vue";

type Job = {
  id: string;
  status: "running" | "completed" | "failed";
  stage: "fetching" | "importing" | null;
  limit: number;
  report: {
    examined: number;
    created: number;
    updated: number;
    skipped: number;
    review: number;
    errors: string[];
  } | null;
  error: string | null;
};
const base = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const job = ref<Job | null>(null),
  limit = ref<number | undefined>(30),
  error = ref(""),
  loading = ref(false);
const running = computed(() => job.value?.status === "running");
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
let generation = 0;
const pendingKey = "russia-expo-pending-job";
let pendingId: string | null = null;
try {
  pendingId = sessionStorage.getItem(pendingKey);
} catch {
  /* Storage may be unavailable. */
}
function rememberPending(id: string | null) {
  pendingId = id;
  try {
    if (id) sessionStorage.setItem(pendingKey, id);
    else sessionStorage.removeItem(pendingKey);
  } catch {
    /* Keep tracking on this page. */
  }
}
function updateJob(next: Job | null) {
  job.value = next;
  if (!next) {
    rememberPending(null);
    return;
  }
  if (next.status === "running") {
    rememberPending(next.id);
    return;
  }
  if (next.id !== pendingId) return;
  rememberPending(null);
  if (next.status === "completed" && next.report) {
    const { created, updated, skipped, errors } = next.report;
    ElNotification({
      title: "Сбор данных завершён",
      message: `Добавлено: ${created}, обновлено: ${updated}${skipped ? `, пропущено: ${skipped}` : ""}. Подробности — в отчёте.`,
      icon: CircleCheckFilled,
      customClass: skipped || errors.length ? "collection-finished-warning" : "collection-finished-success",
      duration: 6000,
    });
  } else if (next.status === "failed") {
    ElNotification({
      title: "Не удалось завершить сбор",
      message: "Подробности — на странице импорта.",
      type: "error",
      duration: 6000,
    });
  }
}
async function refresh() {
  const requestGeneration = generation;
  try {
    const response = await protectedFetch(`${base}/api/russia-expo/job`);
    if (!response.ok)
      throw new Error(
        "Не удалось получить состояние сбора. Проверьте соединение с API.",
      );
    const data = (await response.json()) as { job: Job | null };
    if (disposed || requestGeneration !== generation) return;
    updateJob(data.job);
    error.value = "";
    if (running.value) timer = setTimeout(refresh, 2000);
  } catch (e) {
    if (disposed || requestGeneration !== generation) return;
    error.value =
      e instanceof Error ? e.message : "Ошибка соединения с сервером.";
    timer = setTimeout(refresh, 5000);
  }
}
async function start() {
  if (
    loading.value ||
    running.value ||
    !Number.isInteger(limit.value) ||
    !limit.value ||
    limit.value < 1 ||
    limit.value > 1000
  )
    return;
  generation++;
  clearTimeout(timer);
  loading.value = true;
  error.value = "";
  try {
    const response = await protectedFetch(`${base}/api/russia-expo/job`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: limit.value }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(data?.error?.message || "Не удалось запустить сбор.");
    const started = data.job as Job;
    rememberPending(started.id);
    updateJob(started);
    clearTimeout(timer);
    timer = setTimeout(refresh, 1000);
  } catch (e) {
    error.value =
      e instanceof Error ? e.message : "Ошибка соединения с сервером.";
    timer = setTimeout(refresh, 5000);
  } finally {
    loading.value = false;
  }
}
onMounted(refresh);
onUnmounted(() => {
  disposed = true;
  clearTimeout(timer);
});
</script>

<template>
  <section class="panel" aria-labelledby="source-heading">
    <h2 id="source-heading">Сбор из Russia Expo</h2>
    <p>
      Загрузите данные из открытого каталога. Неоднозначные записи попадут в
      <a href="/review">очередь проверки</a>, а данные существующих записей
      этого источника могут обновиться.
    </p>
    <div class="controls">
      <label for="source-limit">Максимум записей</label
      ><ElInputNumber
        id="source-limit"
        v-model="limit"
        :min="1"
        :max="1000"
        :step="1"
        step-strictly
        :disabled="running || loading"
      /><ElButton
        type="primary"
        :loading="loading || running"
        :disabled="running || !limit"
        @click="start"
        >{{ running ? "Сбор выполняется" : "Запустить сбор" }}</ElButton
      >
    </div>
    <p class="hint">
      От 1 до 1000 подходящих записей; каталог источника скачивается целиком.
      Повторный запуск обновляет ранее загруженные карточки.
    </p>
    <p v-if="running" role="status">
      {{
        job?.stage === "fetching"
          ? "Получаем каталог источника…"
          : "Обрабатываем и сохраняем записи…"
      }}
      Можно вернуться на эту страницу позже.
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="job?.status === 'failed'" class="error" role="alert">
      {{ job.error }} Часть записей могла сохраниться; повторный запуск
      продолжит обработку.
    </p>
    <div v-if="job?.status === 'completed' && job.report" aria-live="polite">
      <h3>Результат сбора</h3>
      <div class="summary">
        <span
          >Рассмотрено: <strong>{{ job.report.examined }}</strong></span
        ><span
          >Добавлено: <strong>{{ job.report.created }}</strong></span
        ><span
          >Обновлено: <strong>{{ job.report.updated }}</strong></span
        ><span
          >Пропущено: <strong>{{ job.report.skipped }}</strong></span
        ><span
          >На проверке: <strong>{{ job.report.review }}</strong></span
        >
      </div>
      <details v-if="job.report.errors.length">
        <summary>Причины и ошибки: {{ job.report.errors.length }}</summary>
        <ul>
          <li v-for="(item, index) in job.report.errors" :key="index">
            {{ item }}
          </li>
        </ul>
      </details>
      <p class="hint">
        Данные источника требуют проверки. Лимит последнего запуска:
        {{ job.limit }}.
      </p>
    </div>
  </section>
</template>

<style scoped>
.panel {
  background: white;
  border: 1px solid #dbe7df;
  border-radius: 18px;
  padding: 24px;
  margin: 16px 0;
}
h2 {
  margin: 0;
  font-size: 22px;
}
p,
.hint {
  color: #63746b;
}
a {
  color: #267347;
}
.controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 20px;
}
.hint {
  font-size: 14px;
}
.error {
  color: #a4372b;
}
.summary {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 20px 0;
}
.summary span {
  padding: 8px 12px;
  border-radius: 9px;
  background: #eff7f1;
}
details {
  overflow-wrap: anywhere;
}
li {
  margin: 6px 0;
}
</style>

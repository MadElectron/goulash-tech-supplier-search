<script setup lang="ts">
import { protectedFetch } from './auth';
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { ElButton } from 'element-plus';
import { Document, UploadFilled, CircleCheck, Close } from '@element-plus/icons-vue';
import ToolsMenu from './components/ToolsMenu.vue';
import RussiaExpoImport from './components/RussiaExpoImport.vue';

type Entry = { row: number; status: string; reason?: string };
type Report = { mode: 'preview' | 'import'; total: number; results: Entry[] };
const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const names: Record<string, string> = {
  ready: 'Готово к импорту',
  created: 'Добавлено',
  unchanged: 'Уже загружено',
  invalid: 'Ошибка данных',
  conflict: 'Конфликт',
  error: 'Ошибка сохранения',
};
const report = ref<Report | null>(null),
  fileName = ref(''),
  busy = ref(false),
  error = ref('');
const contents = shallowRef<Uint8Array | null>(null);
const fileInput = ref<HTMLInputElement | null>(null),
  dragging = ref(false),
  fileSize = ref(0);
const uploadPanel = ref<HTMLElement | null>(null);
let selection = 0;
const summary = computed(() =>
  report.value
    ? Object.entries(
        report.value.results.reduce<Record<string, number>>((totals, entry) => {
          totals[entry.status] = (totals[entry.status] || 0) + 1;
          return totals;
        }, {}),
      ).map(([status, count]) => ({ label: names[status] || status, count }))
    : [],
);
const canImport = computed(
  () =>
    report.value?.mode === 'preview' &&
    report.value.results.some((entry) => entry.status === 'ready' || entry.status === 'conflict'),
);
/** Проверяет выбранный файл и запускает предварительную обработку CSV. */
async function selectFile(file?: File) {
  const seq = ++selection;
  report.value = null;
  error.value = '';
  contents.value = null;
  fileName.value = file?.name || '';
  fileSize.value = file?.size || 0;
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.csv')) {
    error.value = 'Выберите файл с расширением .csv.';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    error.value = 'Размер файла превышает 5 МиБ.';
    return;
  }
  if (!file.size) {
    error.value = 'Файл пуст.';
    return;
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (seq === selection) {
      contents.value = bytes;
      await send(false);
    }
  } catch {
    if (seq === selection) error.value = 'Не удалось прочитать файл.';
  }
}
/** Передаёт выбранный через диалог файл на проверку. */
function choose(event: Event) {
  const input = event.target as HTMLInputElement;
  void selectFile(input.files?.[0]);
  input.value = '';
}
/** Обрабатывает перетаскивание одного файла в область загрузки. */
function drop(event: DragEvent) {
  event.preventDefault();
  dragging.value = false;
  if (busy.value || !(event.target instanceof Node) || !uploadPanel.value?.contains(event.target))
    return;
  const files = event.dataTransfer?.files;
  if (files && files.length > 1) {
    selection++;
    contents.value = null;
    report.value = null;
    fileName.value = '';
    error.value = 'Выберите только один CSV-файл.';
    return;
  }
  if (files?.length) void selectFile(files[0]);
}
/** Показывает область сброса, когда файл находится над панелью загрузки. */
function dragOver(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  dragging.value =
    !busy.value && event.target instanceof Node && !!uploadPanel.value?.contains(event.target);
}
/** Скрывает область сброса при выходе файла за пределы окна. */
function dragLeave(event: DragEvent) {
  if (!event.relatedTarget) dragging.value = false;
}
onMounted(() => {
  window.addEventListener('dragover', dragOver);
  window.addEventListener('dragleave', dragLeave);
  window.addEventListener('drop', drop);
});
onUnmounted(() => {
  window.removeEventListener('dragover', dragOver);
  window.removeEventListener('dragleave', dragLeave);
  window.removeEventListener('drop', drop);
});
/** Сбрасывает выбранный файл и результаты проверки. */
function removeFile() {
  if (!busy.value) void selectFile();
}
const sizeLabel = computed(() =>
  fileSize.value < 1024
    ? `${fileSize.value} Б`
    : fileSize.value < 1024 * 1024
      ? `${(fileSize.value / 1024).toFixed(1)} КБ`
      : `${(fileSize.value / (1024 * 1024)).toFixed(2)} МБ`,
);
/** Отправляет файл на предварительную проверку или подтверждённый импорт. */
async function send(apply: boolean) {
  if (!contents.value || busy.value || (apply && !canImport.value)) return;
  busy.value = true;
  error.value = '';
  if (!apply) report.value = null;
  try {
    const response = await protectedFetch(`${base}/api/csv/${apply ? 'import' : 'preview'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: contents.value.slice().buffer,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error?.message || 'Не удалось обработать файл.');
    report.value = data as Report;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Ошибка соединения с сервером.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="shell">
    <header><a class="home" href="/">← Goulash.tech</a><ToolsMenu /></header>
    <main>
      <h1>Импорт поставщиков</h1>
      <p class="intro">Загрузите CSV или соберите данные из открытого источника.</p>
      <RussiaExpoImport />
      <section ref="uploadPanel" class="panel upload-panel" aria-labelledby="file-heading">
        <div class="panel-heading">
          <div>
            <h2 id="file-heading">Файл с поставщиками</h2>
            <p>CSV в UTF-8, не больше 5 МиБ</p>
          </div>
          <a :href="`${base}/api/csv/template`" download>Скачать шаблон ↓</a>
        </div>
        <p class="hint">Замените демонстрационные данные в шаблоне своими перед импортом.</p>
        <input
          id="csv-file"
          ref="fileInput"
          class="file-input"
          type="file"
          accept=".csv,text/csv"
          :disabled="busy"
          tabindex="-1"
          aria-label="CSV-файл"
          @change="choose"
        />
        <div v-if="!fileName" class="file-prompt">
          <div class="upload-icon"><UploadFilled aria-hidden="true" /></div>
          <strong>Выберите CSV-файл</strong>
          <span>или перетащите файл в этот блок</span>
          <ElButton class="choose-button" :disabled="busy" @click="fileInput?.click()"
            >Выбрать файл</ElButton
          >
          <small>CSV · до 5 МиБ</small>
        </div>
        <div v-else class="selected-file">
          <div class="document-icon"><Document aria-hidden="true" /></div>
          <div class="file-info">
            <strong class="filename">{{ fileName }}</strong><span
              >{{ sizeLabel }}<template v-if="busy && !report"> · Проверяем файл…</template
              ><template v-else-if="report"> · Проверка завершена</template
              ><template v-else-if="!error"> · Читаем файл…</template></span
            >
          </div>
          <CircleCheck v-if="report" class="file-check" aria-hidden="true" />
          <button
            class="remove-file"
            type="button"
            :disabled="busy"
            aria-label="Убрать выбранный файл"
            @click="removeFile"
          >
            <Close aria-hidden="true" />
          </button>
        </div>
        <div class="actions" v-if="fileName">
          <ElButton v-if="error && contents" :disabled="busy" @click="send(false)"
            >Повторить проверку</ElButton
          ><ElButton :disabled="busy" @click="fileInput?.click()">Выбрать другой</ElButton>
        </div>
        <div v-if="dragging" class="drop-overlay" aria-hidden="true">
          <div>
            <UploadFilled /><strong>Отпустите файл для проверки</strong><span>CSV · до 5 МиБ</span>
          </div>
        </div>
      </section>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <section v-if="report" class="panel" aria-live="polite" aria-labelledby="report-heading">
        <h2 id="report-heading">
          {{ report.mode === 'preview' ? 'Результат проверки' : 'Результат импорта' }}
        </h2>
        <p>Строк в файле: {{ report.total }}</p>
        <div class="summary">
          <span v-for="item in summary" :key="item.label"
            >{{ item.label }}: <strong>{{ item.count }}</strong></span
          >
        </div>
        <p v-if="report.mode === 'preview'" class="hint">
          При обработке данные будут проверены повторно. Найденные совпадения можно будет разобрать
          вручную.
        </p>
        <p v-else class="hint">
          Совпадения с поставщиками сохранены в <a href="/review">очереди проверки</a>. Остальные
          конфликты перечислены в отчёте.
        </p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Строка</th>
                <th>Результат</th>
                <th>Подробности</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in report.results" :key="entry.row">
                <td>{{ entry.row }}</td>
                <td>{{ names[entry.status] || entry.status }}</td>
                <td>{{ entry.reason || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="actions" v-if="report.mode === 'preview'">
          <ElButton
            type="primary"
            :loading="busy"
            :disabled="busy || !canImport"
            @click="send(true)"
            >Обработать файл</ElButton
          >
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
.shell {
  max-width: 1050px;
  margin: auto;
  padding: 30px 24px 80px;
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  letter-spacing: 0.08em;
}
.home {
  color: inherit;
  font-size: 20px;
  font-weight: 700;
  text-decoration: none;
  letter-spacing: -0.03em;
}
main {
  margin-top: 65px;
}
h1 {
  font-size: clamp(32px, 5vw, 48px);
  margin-bottom: 12px;
}
h2 {
  margin: 0;
  font-size: 22px;
}
.intro,
.panel-heading p,
.hint {
  color: #63746b;
}
.intro {
  margin-bottom: 32px;
}
.panel {
  background: white;
  border: 1px solid #dbe7df;
  border-radius: 18px;
  padding: 24px;
  margin: 16px 0;
}
.panel-heading {
  display: flex;
  justify-content: space-between;
  align-items: start;
  gap: 16px;
  flex-wrap: wrap;
}
.panel a {
  color: #267347;
}
.hint {
  font-size: 14px;
}
.file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.file-prompt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 18px 12px 4px;
  text-align: center;
}
.file-prompt > span,
.file-prompt small {
  color: #5d7068;
  font-size: 13px;
}
.upload-icon,
.document-icon {
  display: grid;
  place-items: center;
  flex: none;
  background: #e6f2e9;
  color: #538164;
  border-radius: 12px;
}
.upload-icon {
  width: 46px;
  height: 46px;
  margin-bottom: 5px;
}
.upload-icon svg {
  width: 23px;
}
.choose-button {
  margin: 5px 0 0;
}
.upload-panel {
  position: relative;
}
.drop-overlay {
  position: absolute;
  inset: 8px;
  z-index: 2;
  display: grid;
  place-items: center;
  border: 2px dashed #568f6c;
  border-radius: 12px;
  background: rgba(237, 247, 239, 0.96);
  pointer-events: none;
}
.drop-overlay div {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: #315d4d;
}
.drop-overlay svg {
  width: 42px;
}
.drop-overlay span {
  font-size: 13px;
  color: #63746b;
}
.selected-file {
  display: flex;
  align-items: center;
  gap: 14px;
  border: 1px solid #dbe9df;
  border-radius: 12px;
  background: #f8fbf9;
  padding: 16px;
}
.document-icon {
  width: 44px;
  height: 44px;
}
.document-icon svg {
  width: 22px;
}
.file-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.file-info span {
  color: #788b80;
  font-size: 13px;
}
.filename {
  overflow-wrap: anywhere;
}
.file-check {
  width: 20px;
  color: #699778;
  flex: none;
}
.remove-file {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  background: transparent;
  border-radius: 6px;
  color: #7d9185;
  cursor: pointer;
}
.remove-file:hover {
  background: #e7f1ea;
}
.remove-file svg {
  width: 18px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 20px;
}
.actions .el-button + .el-button {
  margin-left: 0;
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
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}
th,
td {
  padding: 12px;
  border-bottom: 1px solid #e5eee8;
  vertical-align: top;
}
th {
  font-size: 13px;
  color: #63746b;
}
</style>

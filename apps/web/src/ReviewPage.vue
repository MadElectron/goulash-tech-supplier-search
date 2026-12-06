<script setup lang="ts">
import { protectedFetch } from './auth';
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { ElButton, ElOption, ElSelect } from 'element-plus';
import type { Category } from './types';
import ToolsMenu from './components/ToolsMenu.vue';

type Review = {
  id: string;
  sourceName: string;
  sourceUrl: string;
  reason: string;
  rawData: Record<string, unknown>;
};
type CsvReview = Review & {
  snapshot: null | {
    version: string;
    current: {
      name: string;
      inn: string | null;
      website: string | null;
      phone: string[];
      email: string[];
      delivery_terms: string | null;
      delivery_regions: string[];
      min_order_value: string | null;
      min_order_unit: string | null;
      product: {
        name: string;
        category: string | null;
        price: string | null;
        unit: string | null;
      }[];
      sources: { name: string; url: string }[];
    };
  };
};
const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const items = ref<Review[]>([]),
  categories = ref<Category[]>([]),
  selected = ref<Record<string, string>>({});
const csvItems = ref<CsvReview[]>([]),
  csvFields = ref<Record<string, string[]>>({});
const reviewCursor = ref<string | null>(null),
  csvCursor = ref<string | null>(null);
const reviewMoreBusy = ref(false),
  csvMoreBusy = ref(false),
  reviewMoreError = ref(''),
  csvMoreError = ref('');
const reviewSentinel = ref<HTMLElement | null>(null),
  csvSentinel = ref<HTMLElement | null>(null);
// Ответы старой загрузки игнорируются после обновления страницы или ухода с неё.
let observer: IntersectionObserver | undefined,
  generation = 0;
const fields = [
  { key: 'website', label: 'Сайт', column: 'website' },
  { key: 'phone', label: 'Телефон (добавить)', column: 'phone' },
  { key: 'email', label: 'Email (добавить)', column: 'email' },
  { key: 'delivery_terms', label: 'Условия доставки', column: 'delivery_terms' },
  { key: 'delivery_regions', label: 'Регионы доставки (добавить)', column: 'delivery_regions' },
  { key: 'min_order_value', label: 'Минимальный заказ', column: 'min_order_value' },
  { key: 'product', label: 'Добавить предложение', column: 'product_name' },
  { key: 'product_price', label: 'Обновить цену существующего предложения', column: 'price_from' },
];
const loading = ref(true),
  busy = ref(''),
  error = ref(''),
  message = ref('');
/** Возвращает строковое поле исходной записи или пустую строку. */
function value(row: Review, key: string) {
  const field = row.rawData[key];
  return typeof field === 'string' ? field : '';
}
/** Проверяет ссылку источника перед отображением в интерфейсе. */
function link(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
/** Загружает первые порции обеих очередей и справочник категорий. */
async function load() {
  const request = ++generation;
  loading.value = true;
  error.value = '';
  reviewMoreError.value = '';
  csvMoreError.value = '';
  try {
    const [reviews, csv, cats] = await Promise.all([
      protectedFetch(`${base}/api/reviews`),
      protectedFetch(`${base}/api/csv-reviews`),
      protectedFetch(`${base}/api/categories`),
    ]);
    if (!reviews.ok || !csv.ok || !cats.ok)
      throw new Error('Не удалось загрузить очередь. Проверьте соединение с API.');
    const [reviewData, csvData, categoryData] = await Promise.all([
      reviews.json(),
      csv.json(),
      cats.json(),
    ]);
    if (request !== generation) return;
    items.value = reviewData.items;
    reviewCursor.value = reviewData.nextCursor;
    csvItems.value = csvData.items;
    csvCursor.value = csvData.nextCursor;
    selected.value = {};
    csvFields.value = Object.fromEntries(csvItems.value.map((item) => [item.id, []]));
    categories.value = categoryData.items;
  } catch (e) {
    if (request === generation) error.value = e instanceof Error ? e.message : 'Ошибка загрузки';
  } finally {
    if (request === generation) loading.value = false;
  }
}
/** Добавляет следующую порцию выбранной очереди, сохраняя уже сделанный выбор. */
async function loadMore(kind: 'csv' | 'review') {
  const cursor = kind === 'csv' ? csvCursor : reviewCursor;
  const pending = kind === 'csv' ? csvMoreBusy : reviewMoreBusy;
  const problem = kind === 'csv' ? csvMoreError : reviewMoreError;
  if (!cursor.value || pending.value || loading.value) return;
  const request = generation,
    next = cursor.value;
  pending.value = true;
  problem.value = '';
  try {
    const response = await protectedFetch(
      `${base}/api/${kind === 'csv' ? 'csv-reviews' : 'reviews'}?cursor=${encodeURIComponent(next)}`,
    );
    if (!response.ok) throw new Error('Не удалось загрузить следующие записи.');
    const data = await response.json();
    if (request !== generation) return;
    if (kind === 'csv') {
      const known = new Set(csvItems.value.map((item) => item.id));
      const added = (data.items as CsvReview[]).filter((item) => !known.has(item.id));
      csvItems.value.push(...added);
      for (const item of added) csvFields.value[item.id] = [];
      csvCursor.value = data.nextCursor;
    } else {
      const known = new Set(items.value.map((item) => item.id));
      items.value.push(...(data.items as Review[]).filter((item) => !known.has(item.id)));
      reviewCursor.value = data.nextCursor;
    }
  } catch (e) {
    if (request === generation) problem.value = e instanceof Error ? e.message : 'Ошибка загрузки';
  } finally {
    pending.value = false;
  }
}
/** Форматирует текущее значение поля поставщика для сравнения с CSV. */
function existing(row: CsvReview, key: string) {
  const current = row.snapshot?.current;
  if (!current) return 'Поставщик не найден';
  if (key === 'product' || key === 'product_price')
    return (
      current.product
        .map((p) => `${p.name}${p.price ? ` · ${p.price} ${p.unit || ''}` : ''}`)
        .join('; ') || 'Нет данных'
    );
  if (key === 'min_order_value')
    return current.min_order_value
      ? `${current.min_order_value} ${current.min_order_unit || ''}`
      : 'Нет данных';
  const result = current[key as keyof typeof current];
  return Array.isArray(result)
    ? result.join(' · ') || 'Нет данных'
    : typeof result === 'string' && result
      ? result
      : 'Нет данных';
}
/** Форматирует предложенное в CSV значение для сравнения с текущим. */
function incoming(row: CsvReview, key: string, column: string) {
  if (key === 'product_price')
    return `${value(row, 'product_name')}: ${value(row, 'price_from')} ${value(row, 'price_unit')}`;
  if (key === 'product')
    return `${value(row, column)} · ${value(row, 'category_slug')}${value(row, 'price_from') ? ` · ${value(row, 'price_from')} ${value(row, 'price_unit')}` : ''}`;
  if (key === 'min_order_value') return `${value(row, column)} ${value(row, 'min_order_unit')}`;
  return value(row, column);
}
/** Отправляет решение по CSV-конфликту и удаляет обработанную карточку из списка. */
async function decideCsv(row: CsvReview, decision: 'accept' | 'reject') {
  const fieldsToAccept = csvFields.value[row.id] || [];
  if (decision === 'accept' && (!fieldsToAccept.length || !row.snapshot)) {
    error.value = 'Выберите сведения для сохранения.';
    return;
  }
  busy.value = row.id;
  error.value = '';
  message.value = '';
  try {
    const response = await protectedFetch(
      `${base}/api/csv-reviews/${encodeURIComponent(row.id)}/decision`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          decision === 'accept'
            ? { decision, fields: fieldsToAccept, version: row.snapshot!.version }
            : { decision },
        ),
      },
    );
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error?.message || 'Не удалось сохранить решение.');
    }
    csvItems.value = csvItems.value.filter((item) => item.id !== row.id);
    if (!csvItems.value.length && csvCursor.value) void loadMore('csv');
    message.value =
      decision === 'accept' ? 'Выбранные сведения сохранены.' : 'Версия CSV отклонена.';
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Ошибка сохранения';
  } finally {
    busy.value = '';
  }
}
/** Подтверждает категорию или отклоняет запись Russia Expo. */
async function decide(row: Review, decision: 'approve' | 'reject') {
  if (decision === 'approve' && !selected.value[row.id]) {
    error.value = 'Выберите категорию для подтверждения.';
    return;
  }
  busy.value = row.id;
  error.value = '';
  message.value = '';
  try {
    const response = await protectedFetch(
      `${base}/api/reviews/${encodeURIComponent(row.id)}/decision`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          decision === 'approve' ? { decision, category: selected.value[row.id] } : { decision },
        ),
      },
    );
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error?.message || 'Не удалось сохранить решение.');
    }
    items.value = items.value.filter((item) => item.id !== row.id);
    if (!items.value.length && reviewCursor.value) void loadMore('review');
    message.value = decision === 'approve' ? 'Карточка добавлена в каталог.' : 'Запись отклонена.';
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Ошибка сохранения';
  } finally {
    busy.value = '';
  }
}
onMounted(() => {
  if ('IntersectionObserver' in window)
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            if (entry.target === csvSentinel.value && !csvMoreError.value) void loadMore('csv');
            if (entry.target === reviewSentinel.value && !reviewMoreError.value)
              void loadMore('review');
          }
      },
      { rootMargin: '300px' },
    );
  void load();
});
watch([csvSentinel, reviewSentinel], ([csv, review]) => {
  observer?.disconnect();
  if (csv) observer?.observe(csv);
  if (review) observer?.observe(review);
});
onUnmounted(() => {
  generation++;
  observer?.disconnect();
});
</script>

<template>
  <div class="review-shell">
    <header><a href="/" class="home">← Goulash.tech</a><ToolsMenu /></header>
    <main>
      <h1>Проверка поставщиков</h1>
      <p class="intro-text">
        Сверьте сведения с источником и выберите категорию. Сайт и условия поставщика требуют
        проверки.
      </p>
      <p v-if="message" class="notice" role="status">{{ message }}</p>
      <p v-if="error" class="problem" role="alert">{{ error }}</p>
      <div v-if="loading" class="empty">Загружаем записи…</div>
      <div v-else-if="error && !items.length && !csvItems.length" class="empty">
        <ElButton @click="load">Попробовать снова</ElButton>
      </div>
      <div
        v-else-if="!items.length && !csvItems.length && !csvCursor && !reviewCursor"
        class="empty"
      >
        Всё проверено — новых записей нет.
      </div>
      <article v-for="item in csvItems" :key="item.id" class="review-card">
        <div class="top">
          <div>
            <h2>{{ value(item, 'supplier_name') }}</h2>
            <p>CSV · ИНН {{ value(item, 'inn') || 'не указан' }}</p>
          </div>
          <span>СРАВНЕНИЕ С КАТАЛОГОМ</span>
        </div>
        <p><strong>Причина:</strong> {{ item.reason }}</p>
        <p>
          Карточка в каталоге: {{ item.snapshot?.current.name || 'не найдена'
          }}<template v-if="item.snapshot?.current.inn">
            · ИНН {{ item.snapshot.current.inn }}</template
          >
        </p>
        <p class="links">
          <a
            v-if="link(item.sourceUrl)"
            :href="link(item.sourceUrl) ?? undefined"
            target="_blank"
            rel="noopener noreferrer"
            >{{ item.sourceName }} ↗</a
          ><template v-for="source in item.snapshot?.current.sources || []" :key="source.url"
            ><a
              v-if="source.name !== 'Демонстрационный набор MVP' && link(source.url)"
              :href="link(source.url) ?? undefined"
              target="_blank"
              rel="noopener noreferrer"
              >{{ source.name }} ↗</a
            ><span v-else>{{ source.name }}</span></template
          >
        </p>
        <p class="muted">
          Выберите, что принять из CSV. Контакты и регионы добавляются к существующим; сайт,
          условия, минимальный заказ и цена заменяются. Для товара выберите добавление или изменение
          цены.
        </p>
        <div class="comparison">
          <div class="comparison-head">
            <span>Принять</span><span>Сейчас</span><span>Из CSV</span>
          </div>
          <template v-for="field in fields" :key="field.key"
            ><div v-if="value(item, field.column)" class="comparison-row">
              <label
                ><input
                  v-model="csvFields[item.id]"
                  type="checkbox"
                  :value="field.key"
                  :disabled="!!busy || !item.snapshot"
                />
                {{ field.label }}</label
              ><span>{{ existing(item, field.key) }}</span
              ><span>{{ incoming(item, field.key, field.column) }}</span>
            </div></template
          >
        </div>
        <div class="actions">
          <ElButton
            type="primary"
            :loading="busy === item.id"
            :disabled="!!busy || !item.snapshot"
            @click="decideCsv(item, 'accept')"
            >Сохранить выбранное</ElButton
          ><ElButton :disabled="!!busy" @click="decideCsv(item, 'reject')"
            >Отклонить эту версию</ElButton
          ><ElButton :disabled="!!busy" @click="load">Обновить данные</ElButton>
        </div>
        <small
          >Совпадение по названию без ИНН требует особой проверки. Если данных недостаточно,
          оставьте запись в очереди.</small
        >
      </article>
      <div v-if="csvCursor" ref="csvSentinel" class="load-more" aria-live="polite">
        <p v-if="csvMoreError" class="problem" role="alert">{{ csvMoreError }}</p>
        <ElButton :loading="csvMoreBusy" @click="loadMore('csv')">{{
          csvMoreError ? 'Повторить загрузку CSV' : 'Показать ещё записи CSV'
        }}</ElButton>
      </div>
      <article v-for="item in items" :key="item.id" class="review-card">
        <div class="top">
          <div>
            <h2>{{ value(item, 'brand') || value(item, 'legal_name') || 'Без названия' }}</h2>
            <p>
              {{ value(item, 'legal_name')
              }}<template v-if="value(item, 'inn')"> · ИНН {{ value(item, 'inn') }}</template>
            </p>
          </div>
          <span>ТРЕБУЕТ ПРОВЕРКИ</span>
        </div>
        <p>
          <strong>Описание:</strong>
          {{ value(item, 'product_ru') || value(item, 'product_en') || 'Не указано' }}
        </p>
        <p><strong>Причина:</strong> {{ item.reason }}</p>
        <p class="links">
          <a
            v-if="link(item.sourceUrl)"
            :href="link(item.sourceUrl) ?? undefined"
            target="_blank"
            rel="noopener noreferrer"
            >{{ item.sourceName }} ↗</a
          ><a
            v-if="link(value(item, 'website'))"
            :href="link(value(item, 'website')) ?? undefined"
            target="_blank"
            rel="noopener noreferrer"
            >Сайт из источника · не проверен ↗</a
          >
        </p>
        <div class="actions">
          <ElSelect
            v-model="selected[item.id]"
            placeholder="Выберите категорию"
            aria-label="Категория поставщика"
            ><ElOption
              v-for="category in categories"
              :key="category.slug"
              :label="category.name"
              :value="category.slug" /></ElSelect
          ><ElButton
            type="primary"
            :loading="busy === item.id"
            :disabled="!!busy || !selected[item.id]"
            @click="decide(item, 'approve')"
            >Подтвердить</ElButton
          ><ElButton :disabled="!!busy" @click="decide(item, 'reject')">Отклонить</ElButton>
        </div>
        <small
          >Для подтверждения выберите категорию. Чтобы отложить решение, оставьте запись в
          очереди.</small
        >
      </article>
      <div v-if="reviewCursor" ref="reviewSentinel" class="load-more" aria-live="polite">
        <p v-if="reviewMoreError" class="problem" role="alert">{{ reviewMoreError }}</p>
        <ElButton :loading="reviewMoreBusy" @click="loadMore('review')">{{
          reviewMoreError ? 'Повторить загрузку записей' : 'Показать ещё записи Russia Expo'
        }}</ElButton>
      </div>
    </main>
  </div>
</template>

<style scoped>
.review-shell {
  max-width: 1050px;
  margin: auto;
  padding: 30px 24px 80px;
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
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
.intro-text {
  color: #63746b;
  margin-bottom: 32px;
}
.review-card,
.empty {
  background: white;
  border: 1px solid #dbe7df;
  border-radius: 18px;
  padding: 24px;
  margin: 16px 0;
}
.top {
  display: flex;
  justify-content: space-between;
  gap: 15px;
}
.top p,
small {
  color: #66766d;
}
.top span {
  color: #597965;
  font-size: 11px;
  font-weight: 700;
}
.links {
  display: flex;
  gap: 22px;
  flex-wrap: wrap;
}
.links a {
  color: #267347;
}
.actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 24px 0 12px;
  flex-wrap: wrap;
}
.actions .el-select {
  width: min(280px, 100%);
}
.actions .el-button + .el-button {
  margin-left: 0;
}
.problem {
  color: #a4372b;
}
.notice {
  color: #267347;
}
.load-more {
  text-align: center;
  margin: 20px 0 30px;
}
.review-shell :deep(.el-select__placeholder.is-transparent) {
  color: #5d7068;
}
.muted {
  color: #66766d;
  font-size: 14px;
}
.comparison {
  overflow-x: auto;
}
.comparison-head,
.comparison-row {
  min-width: 680px;
  display: grid;
  grid-template-columns: 1.2fr 1fr 1fr;
  gap: 14px;
  padding: 12px 0;
  border-bottom: 1px solid #e5eee8;
  align-items: start;
}
.comparison-head {
  color: #66766d;
  font-size: 13px;
}
.comparison-row span {
  overflow-wrap: anywhere;
}
.comparison-row :deep(.el-checkbox) {
  height: auto;
  align-items: flex-start;
  white-space: normal;
}
</style>

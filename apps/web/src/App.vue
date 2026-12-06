<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref } from 'vue';
import { ElButton, ElConfigProvider, ElMessage, ElMessageBox } from 'element-plus';
import { protectedFetch } from './auth';
import ru from 'element-plus/es/locale/lang/ru';
import { downloadSuppliersCsv, getCategories, getRegions, getSuppliers } from './api';
import SearchFilters from './components/SearchFilters.vue';
import SupplierCard from './components/SupplierCard.vue';
import ToolsMenu from './components/ToolsMenu.vue';
import ComparisonBar from './components/ComparisonBar.vue';
import SupplierComparison from './components/SupplierComparison.vue';
import type { AvailabilityFilters, Category, Region, SearchResult, Supplier } from './types';

const categories = ref<Category[]>([]),
  regions = ref<Region[]>([]);
const category = ref(''),
  regionId = ref('');
const emptyAvailability = (): AvailabilityFilters => ({
  hasContacts: false,
  hasPrice: false,
  hasDelivery: false,
  hasDocuments: false,
});
const availability = ref(emptyAvailability());
const resetKey = ref(0);
const applied = ref({ category: '', regionId: '', page: 1, ...emptyAvailability() });
const result = ref<SearchResult | null>(null);
const loading = ref(false),
  categoryError = ref(false),
  regionError = ref(false),
  error = ref(false);
const exporting = ref(false),
  exportError = ref('');
const hasSearched = ref(false);
const resultsSection = ref<HTMLElement | null>(null);
const comparison = ref<Supplier[]>([]),
  comparisonOpen = ref(false);
/** Очищает выбранных поставщиков и закрывает окно сравнения. */
function clearComparison() {
  comparison.value = [];
  comparisonOpen.value = false;
}
/** Удаляет поставщика из сравнения и закрывает его при недостаточном числе карточек. */
function removeComparison(id: string) {
  comparison.value = comparison.value.filter((supplier) => supplier.id !== id);
  if (comparison.value.length < 2) comparisonOpen.value = false;
}
/** Добавляет или убирает поставщика из сравнения с ограничением количества. */
function toggleComparison(supplier: Supplier) {
  if (comparison.value.some((item) => item.id === supplier.id)) removeComparison(supplier.id);
  else if (comparison.value.length < 3) comparison.value.push(supplier);
}
let controller: AbortController | undefined;
/** Загружает категории для фильтра и отслеживает ошибку запроса. */
async function loadCategories() {
  try {
    categories.value = (await getCategories()).items;
    categoryError.value = false;
  } catch {
    categoryError.value = true;
  }
}
/** Загружает регионы для фильтра и отслеживает ошибку запроса. */
async function loadRegions() {
  try {
    regions.value = (await getRegions()).items;
    regionError.value = false;
  } catch {
    regionError.value = true;
  }
}
/** Загружает текущую страницу поиска, отменяя предыдущий запрос. */
async function loadSuppliers() {
  controller?.abort();
  const request = new AbortController();
  controller = request;
  loading.value = true;
  error.value = false;
  try {
    result.value = await getSuppliers(applied.value, request.signal);
  } catch {
    if (!request.signal.aborted) {
      error.value = true;
      result.value = null;
    }
  } finally {
    if (controller === request) loading.value = false;
  }
}
/** Скрывает выбранного поставщика после подтверждения и обновляет выдачу. */
async function hideSupplier(supplier: Supplier) {
  try {
    await ElMessageBox.confirm(
      `«${supplier.name}» исчезнет из поиска и выгрузки. Его можно вернуть через меню «Инструменты».`,
      'Скрыть поставщика?',
      { confirmButtonText: 'Скрыть', cancelButtonText: 'Отмена', type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
    const response = await protectedFetch(
      `${base}/api/supplier-management/${encodeURIComponent(supplier.id)}/visibility`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: true }),
      },
    );
    if (!response.ok)
      throw new Error(
        response.status === 401
          ? 'Сессия закончилась. Войдите снова.'
          : 'Не удалось скрыть поставщика.',
      );
    removeComparison(supplier.id);
    if (result.value && result.value.items.length === 1 && applied.value.page > 1)
      applied.value = { ...applied.value, page: applied.value.page - 1 };
    await loadSuppliers();
    ElMessage.success('Поставщик скрыт из каталога');
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : 'Не удалось скрыть поставщика.');
  }
}
/** Применяет фильтры, запускает поиск и прокручивает страницу к результатам. */
async function search() {
  clearComparison();
  exportError.value = '';
  applied.value = {
    category: category.value,
    regionId: regionId.value,
    page: 1,
    ...availability.value,
  };
  hasSearched.value = true;
  void loadSuppliers();
  await nextTick();
  resultsSection.value?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'start',
  });
}
/** Сбрасывает фильтры, результаты и сравнение в исходное состояние. */
function reset() {
  clearComparison();
  exportError.value = '';
  controller?.abort();
  controller = undefined;
  category.value = '';
  regionId.value = '';
  availability.value = emptyAvailability();
  resetKey.value++;
  applied.value = { category: '', regionId: '', page: 1, ...emptyAvailability() };
  hasSearched.value = false;
  result.value = null;
  loading.value = false;
  error.value = false;
  window.scrollTo({
    top: 0,
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}
/** Применяет выбранный номер страницы и загружает результаты. */
function page(value: number) {
  applied.value = { ...applied.value, page: value };
  void loadSuppliers();
}
/** Запускает выгрузку текущей выборки и отображает возможную ошибку. */
async function exportCsv() {
  exporting.value = true;
  exportError.value = '';
  try {
    await downloadSuppliersCsv(applied.value);
  } catch (e) {
    exportError.value = e instanceof Error ? e.message : 'Не удалось выгрузить файл';
  } finally {
    exporting.value = false;
  }
}
onMounted(() => {
  void loadCategories();
  void loadRegions();
});
onUnmounted(() => controller?.abort());
</script>

<template>
  <ElConfigProvider :locale="ru"
    ><div class="app-shell" :class="{ 'has-comparison': comparison.length }">
      <header class="site-header">
        <div class="container header-inner">
          <a href="/" class="brand" aria-label="Goulash.tech — на главную"
            ><svg class="brand-symbol" viewBox="0 0 48 48" fill="none" aria-hidden="true">
              <path
                d="M35.8708 0H11.6535C5.21774 0 0 5.24615 0 11.7169V36.0662C0 42.5369 5.21774 47.7831 11.6535 47.7831H35.8708C42.3065 47.7831 47.5243 42.5369 47.5243 36.0662V11.7154C47.5243 5.24462 42.3065 0 35.8708 0Z"
                fill="#00FFFF"
              />
              <path
                d="M15.8418 15.9297H7.92188V23.8928V31.8558H15.8418V23.8928V15.9297ZM31.6827 15.9295V7.96484H23.7628H15.8413V15.9295H23.7628H31.6827ZM15.8413 31.8555V39.8201H23.7628H31.6827V31.8555H23.7628H15.8413ZM39.6031 23.8945H31.6831V31.8576H39.6031V23.8945Z"
                fill="#040406"
              /></svg
            ><span>Goulash.tech</span></a
          >
          <div class="header-note"><span class="header-note-dot"></span> СЕРВИС ДЛЯ ЗАКУПОК</div>
          <ToolsMenu />
        </div>
      </header>
      <main class="container">
        <div class="intro">
          <section class="hero">
            <div class="eyebrow">
              <span class="eyebrow-line"></span> ПОИСК ПОСТАВЩИКОВ ДЛЯ ВАШЕГО БИЗНЕСА
            </div>
            <h1>Нужный продукт.<br /><em>Надёжный поставщик.</em></h1>
            <p>
              Ингредиенты, готовая продукция и упаковка —<br class="desktop-break" />
              найдите подходящие предложения в вашем регионе.
            </p>
          </section>
          <section aria-label="Фильтры поиска">
            <SearchFilters
              v-model:category="category"
              v-model:region-id="regionId"
              v-model:availability="availability"
              :reset-key="resetKey"
              :categories="categories"
              :regions="regions"
              :loading="loading"
              :category-error="categoryError"
              :region-error="regionError"
              @search="search"
              @reset="reset"
              @retry-categories="loadCategories"
              @retry-regions="loadRegions"
            />
          </section>
          <div class="demo-note">
            <span aria-hidden="true">ⓘ</span> В каталоге могут встречаться демонстрационные записи.
            Проверяйте источник, контакты и условия перед обращением.
          </div>
        </div>
        <section
          v-if="hasSearched"
          ref="resultsSection"
          class="results"
          aria-labelledby="results-title"
          aria-live="polite"
        >
          <div class="results-heading">
            <div>
              <span class="section-kicker">КАТАЛОГ ПОСТАВЩИКОВ</span>
              <h2 id="results-title">
                {{
                  applied.category ||
                  applied.regionId ||
                  applied.hasContacts ||
                  applied.hasPrice ||
                  applied.hasDelivery ||
                  applied.hasDocuments
                    ? 'Результаты поиска'
                    : 'Все поставщики'
                }}
              </h2>
            </div>
            <span v-if="result && !loading && !error" class="result-count"
              >НАЙДЕНО <strong>{{ result.pagination.total }}</strong></span
            >
          </div>
          <div v-if="result && result.items.length && !loading && !error" class="export-actions">
            <ElButton :loading="exporting" @click="exportCsv">Скачать CSV</ElButton
            ><span>Все страницы · только предложения с категорией</span>
          </div>
          <p v-if="exportError" class="export-error" role="alert">{{ exportError }}</p>
          <div v-if="loading" class="state-box">
            <span class="spinner" aria-hidden="true"></span><strong>Ищем поставщиков</strong
            ><span>Загружаем актуальные данные каталога</span>
          </div>
          <div v-else-if="error" class="state-box">
            <strong>Не удалось загрузить поставщиков</strong
            ><span>Проверьте, что сервер API запущен, и попробуйте ещё раз.</span
            ><ElButton @click="loadSuppliers">Попробовать снова</ElButton>
          </div>
          <div v-else-if="result && !result.items.length" class="state-box">
            <strong>Ничего не найдено</strong><span>Попробуйте изменить параметры поиска.</span
            ><ElButton @click="reset">Сбросить фильтры</ElButton>
          </div>
          <div v-else-if="result" class="supplier-list">
            <SupplierCard
              v-for="supplier in result.items"
              :key="supplier.id"
              :supplier="supplier"
              :selected-category="applied.category"
              :selected="comparison.some((item) => item.id === supplier.id)"
              :comparison-full="comparison.length >= 3"
              @toggle-compare="toggleComparison"
              @hide="hideSupplier"
            />
          </div>
          <nav
            v-if="result && result.pagination.totalPages > 1 && !loading && !error"
            class="pagination"
            aria-label="Страницы результатов"
          >
            <ElButton
              :disabled="result.pagination.page <= 1"
              @click="page(result.pagination.page - 1)"
              >← Назад</ElButton
            ><span
              >Страница <strong>{{ result.pagination.page }}</strong> из
              {{ result.pagination.totalPages }}</span
            ><ElButton
              :disabled="result.pagination.page >= result.pagination.totalPages"
              @click="page(result.pagination.page + 1)"
              >Вперёд →</ElButton
            >
          </nav>
        </section>
      </main>
      <footer class="site-footer">
        <div class="container footer-inner">
          <span class="footer-brand">Goulash.tech</span><span>ПОИСК НАЧИНАЕТСЯ ЗДЕСЬ</span
          ><span>Демонстрационная версия</span>
        </div>
      </footer>
      <ComparisonBar
        :suppliers="comparison"
        @remove="removeComparison"
        @clear="clearComparison"
        @open="comparisonOpen = true"
      />
      <SupplierComparison
        v-model="comparisonOpen"
        :suppliers="comparison"
        @remove="removeComparison"
      /></div
  ></ElConfigProvider>
</template>

<style scoped>
.brand {
  letter-spacing: -0.04em;
  font-size: 23px;
}
.brand-symbol {
  width: 34px;
  height: 34px;
  flex: none;
}
.footer-brand {
  letter-spacing: -0.04em;
}
.export-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin: 0 0 16px;
  color: #788888;
  font-size: 11px;
}
.export-error {
  color: #aa4c40;
  font-size: 12px;
}
.has-comparison {
  padding-bottom: 100px;
}
@media (max-width: 760px) {
  .header-inner {
    gap: 10px;
    justify-content: space-between;
  }
}
@media (max-width: 380px) {
  .brand {
    font-size: 20px;
    letter-spacing: -0.8px;
  }
  .brand-symbol {
    width: 28px;
    height: 28px;
  }
}
@media (max-width: 760px) {
  .has-comparison {
    padding-bottom: 190px;
  }
}
</style>

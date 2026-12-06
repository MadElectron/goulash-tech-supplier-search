<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ElButton, ElMessage } from 'element-plus';
import ToolsMenu from './components/ToolsMenu.vue';
import { protectedFetch } from './auth';

type HiddenSupplier = { id: string; name: string; city: string | null; hiddenAt: string };
const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const items = ref<HiddenSupplier[]>([]);
const page = ref(1),
  totalPages = ref(0),
  loading = ref(false),
  busy = ref(''),
  error = ref('');
/** Загружает страницу скрытых поставщиков. */
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const response = await protectedFetch(
      `${base}/api/supplier-management/hidden?page=${page.value}&limit=20`,
    );
    if (!response.ok) throw new Error('Не удалось загрузить скрытых поставщиков.');
    const data = await response.json();
    items.value = data.items;
    totalPages.value = data.pagination.totalPages;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Ошибка загрузки';
  } finally {
    loading.value = false;
  }
}
/** Возвращает поставщика в каталог и обновляет страницу. */
async function restore(supplier: HiddenSupplier) {
  if (busy.value) return;
  busy.value = supplier.id;
  try {
    const response = await protectedFetch(
      `${base}/api/supplier-management/${encodeURIComponent(supplier.id)}/visibility`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: false }),
      },
    );
    if (!response.ok) throw new Error('Не удалось вернуть поставщика.');
    if (items.value.length === 1 && page.value > 1) page.value--;
    await load();
    ElMessage.success('Поставщик возвращён в каталог');
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : 'Ошибка');
  } finally {
    busy.value = '';
  }
}
/** Переходит на выбранную страницу. */
function changePage(value: number) {
  page.value = value;
  void load();
}
onMounted(load);
</script>
<template>
  <div class="app-shell">
    <header class="site-header">
      <div class="container header-inner">
        <a class="home" href="/">← Goulash.tech</a><ToolsMenu />
      </div>
    </header>
    <main class="container hidden-page">
      <h1>Скрытые поставщики</h1>
      <p>Эти поставщики не видны в поиске и выгрузке. Их данные сохранены.</p>
      <p v-if="loading" role="status">Загружаем поставщиков…</p>
      <div v-else-if="error" role="alert">
        <p>{{ error }}</p>
        <ElButton @click="load">Повторить</ElButton>
      </div>
      <p v-else-if="!items.length">Скрытых поставщиков пока нет.</p>
      <ul v-else class="hidden-list">
        <li v-for="supplier in items" :key="supplier.id">
          <div>
            <strong>{{ supplier.name }}</strong><span
              >{{ supplier.city || 'Город не указан' }} · скрыт
              {{ new Date(supplier.hiddenAt).toLocaleDateString('ru-RU') }}</span
            >
          </div>
          <ElButton :loading="busy === supplier.id" :disabled="!!busy" @click="restore(supplier)"
            >Вернуть в каталог</ElButton
          >
        </li>
      </ul>
      <nav v-if="totalPages > 1" class="pagination" aria-label="Страницы скрытых поставщиков">
        <ElButton :disabled="page <= 1 || loading" @click="changePage(page - 1)">← Назад</ElButton
        ><span>Страница {{ page }} из {{ totalPages }}</span
        ><ElButton :disabled="page >= totalPages || loading" @click="changePage(page + 1)"
          >Вперёд →</ElButton
        >
      </nav>
    </main>
  </div>
</template>
<style scoped>
.home {
  color: #315d4d;
  font-weight: 700;
  text-decoration: none;
}
.hidden-page {
  padding-top: 40px;
  padding-bottom: 60px;
}
.hidden-page > p {
  color: #63746b;
}
.hidden-list {
  list-style: none;
  padding: 0;
  margin: 24px 0;
  display: grid;
  gap: 12px;
}
.hidden-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px;
  background: white;
  border: 1px solid #dbe7df;
  border-radius: 12px;
}
.hidden-list li div {
  display: grid;
  gap: 6px;
}
.hidden-list li span {
  color: #63746b;
  font-size: 12px;
}
</style>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ElButton, ElOption, ElSelect } from 'element-plus';
import type { Category } from './types';

type Review = { id: string; sourceName: string; sourceUrl: string; reason: string; rawData: Record<string, unknown> };
const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const items = ref<Review[]>([]), categories = ref<Category[]>([]), selected = ref<Record<string, string>>({});
const loading = ref(true), busy = ref(''), error = ref(''), message = ref('');
function value(row: Review, key: string) { const field = row.rawData[key]; return typeof field === 'string' ? field : ''; }
function link(value: string) { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; } }
async function load() {
  loading.value = true; error.value = '';
  try {
    const [reviews, cats] = await Promise.all([fetch(`${base}/api/reviews`), fetch(`${base}/api/categories`)]);
    if (!reviews.ok || !cats.ok) throw new Error('Не удалось загрузить очередь. Проверьте запуск API и включение локальной проверки.');
    items.value = (await reviews.json()).items; categories.value = (await cats.json()).items;
  } catch (e) { error.value = e instanceof Error ? e.message : 'Ошибка загрузки'; }
  finally { loading.value = false; }
}
async function decide(row: Review, decision: 'approve' | 'reject') {
  if (decision === 'approve' && !selected.value[row.id]) { error.value = 'Выберите категорию для подтверждения.'; return; }
  busy.value = row.id; error.value = ''; message.value = '';
  try {
    const response = await fetch(`${base}/api/reviews/${encodeURIComponent(row.id)}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(decision === 'approve' ? { decision, category: selected.value[row.id] } : { decision }) });
    if (!response.ok) { const data = await response.json().catch(() => null); throw new Error(data?.error?.message || 'Не удалось сохранить решение.'); }
    items.value = items.value.filter(item => item.id !== row.id);
    message.value = decision === 'approve' ? 'Карточка добавлена в каталог.' : 'Запись отклонена.';
  } catch (e) { error.value = e instanceof Error ? e.message : 'Ошибка сохранения'; }
  finally { busy.value = ''; }
}
onMounted(load);
</script>

<template>
  <div class="review-shell">
    <header><a href="/" class="home">← Goulash.tech</a><span>ЛОКАЛЬНАЯ ПРОВЕРКА</span></header>
    <main>
      <h1>Проверка поставщиков</h1>
      <p class="intro-text">Сверьте сведения с источником и выберите категорию. Сайт и условия поставщика требуют проверки.</p>
      <p v-if="message" class="notice" role="status">{{ message }}</p>
      <p v-if="error" class="problem" role="alert">{{ error }}</p>
      <div v-if="loading" class="empty">Загружаем записи…</div>
      <div v-else-if="error && !items.length" class="empty"><ElButton @click="load">Попробовать снова</ElButton></div>
      <div v-else-if="!items.length" class="empty">Всё проверено — новых записей нет.</div>
      <article v-for="item in items" :key="item.id" class="review-card">
        <div class="top"><div><h2>{{ value(item, 'brand') || value(item, 'legal_name') || 'Без названия' }}</h2><p>{{ value(item, 'legal_name') }}<template v-if="value(item, 'inn')"> · ИНН {{ value(item, 'inn') }}</template></p></div><span>ТРЕБУЕТ ПРОВЕРКИ</span></div>
        <p><strong>Описание:</strong> {{ value(item, 'product_ru') || value(item, 'product_en') || 'Не указано' }}</p>
        <p><strong>Причина:</strong> {{ item.reason }}</p>
        <p class="links"><a v-if="link(item.sourceUrl)" :href="link(item.sourceUrl)!" target="_blank" rel="noopener noreferrer">{{ item.sourceName }} ↗</a><a v-if="link(value(item, 'website'))" :href="link(value(item, 'website'))!" target="_blank" rel="noopener noreferrer">Сайт из источника · не проверен ↗</a></p>
        <div class="actions"><ElSelect v-model="selected[item.id]" placeholder="Выберите категорию" aria-label="Категория поставщика"><ElOption v-for="category in categories" :key="category.slug" :label="category.name" :value="category.slug" /></ElSelect><ElButton type="primary" :loading="busy === item.id" :disabled="!!busy" @click="decide(item, 'approve')">Подтвердить</ElButton><ElButton :disabled="!!busy" @click="decide(item, 'reject')">Отклонить</ElButton></div>
        <small>Чтобы отложить решение, оставьте запись в очереди.</small>
      </article>
    </main>
  </div>
</template>

<style scoped>
.review-shell { max-width: 1050px; margin: auto; padding: 30px 24px 80px; }
header { display: flex; justify-content: space-between; align-items: center; font-size: 12px; letter-spacing: .08em; }
.home { color: inherit; font-size: 20px; font-weight: 700; text-decoration: none; letter-spacing: -.03em; }
main { margin-top: 65px; } h1 { font-size: clamp(32px, 5vw, 48px); margin-bottom: 12px; } h2 { margin: 0; font-size: 22px; }
.intro-text { color: #63746b; margin-bottom: 32px; }.review-card, .empty { background: white; border: 1px solid #dbe7df; border-radius: 18px; padding: 24px; margin: 16px 0; }
.top { display: flex; justify-content: space-between; gap: 15px; }.top p, small { color: #66766d; }.top span { color: #597965; font-size: 11px; font-weight: 700; }
.links { display: flex; gap: 22px; flex-wrap: wrap; }.links a { color: #267347; }.actions { display: flex; align-items: center; gap: 12px; margin: 24px 0 12px; flex-wrap: wrap; }.actions .el-select { width: 280px; }.actions .el-button + .el-button { margin-left: 0; }
.problem { color: #a4372b; }.notice { color: #267347; }
</style>

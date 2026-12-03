<script setup lang="ts">
import { computed } from 'vue';
import type { Contact, Supplier } from '../types';

const props = defineProps<{ supplier: Supplier; selectedCategory: string }>();
const categories = computed(() => props.supplier.supplierCategories.filter(c => c.slug !== props.selectedCategory));
const typeLabels: Record<string, string> = { UNKNOWN: 'Тип не указан', MANUFACTURER: 'Производитель', DISTRIBUTOR: 'Дистрибьютор', WHOLESALER: 'Оптовик', FARM: 'Ферма' };
const statusLabels = { DECLARED: 'Заявлены · не подтверждены', UNVERIFIED: 'Не проверено', VERIFIED: 'Статус карточки проверен' };
const documents = computed(() => props.supplier.certificates.count ? `${props.supplier.certificates.count} · ${statusLabels[props.supplier.certificates.status]}` : 'Нет данных о документах');
function safeWeb(value: string | null) { try { const url = new URL(value || ''); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; } }
function contactLink(contact: Contact) {
  if (contact.type === 'PHONE' && /^\+?[\d\s()\-]+$/.test(contact.value)) return `tel:${contact.value.replace(/[\s()\-]/g, '')}`;
  if (contact.type === 'EMAIL' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.value)) return `mailto:${contact.value}`;
  if (contact.type === 'WEBSITE') return safeWeb(contact.value);
  if (contact.type === 'TELEGRAM' && /^@[a-zA-Z0-9_]{5,32}$/.test(contact.value)) return `https://t.me/${contact.value.slice(1)}`;
  return contact.type === 'TELEGRAM' ? safeWeb(contact.value) : null;
}
const site = computed(() => safeWeb(props.supplier.website));
const contacts = computed(() => props.supplier.contacts.filter(c => !(c.type === 'WEBSITE' && site.value && safeWeb(c.value) === site.value)));
const isDemo = computed(() => props.supplier.source.name === 'Демонстрационный набор MVP');
const sourceLink = computed(() => isDemo.value ? null : safeWeb(props.supplier.source.url));
function number(value: string) { return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value)); }
</script>

<template>
  <article class="supplier-card">
    <div class="card-top"><span class="supplier-type"><span class="status-dot"></span>{{ typeLabels[supplier.type] || supplier.type }}</span><span class="location">⌖ {{ supplier.city || 'Город не указан' }}</span></div>
    <h3>{{ supplier.name }}</h3>
    <div class="offer-list">
      <div v-for="offer in supplier.matchingOffers" :key="offer.id" class="offer-row">
        <span>{{ offer.name }}</span>
        <strong>{{ offer.priceFrom !== null ? `от ${number(offer.priceFrom)} ${offer.priceUnit || ''}` : 'Цена не указана' }}</strong>
      </div>
      <p v-if="!supplier.matchingOffers.length" class="muted">Предложения не указаны</p>
    </div>
    <div class="details-grid">
      <div><span class="detail-label">МИНИМАЛЬНЫЙ ЗАКАЗ</span><span>{{ supplier.minOrderValue !== null ? `${number(supplier.minOrderValue)} ${supplier.minOrderUnit || ''}` : 'Не указан' }}</span></div>
      <div><span class="detail-label">ДОКУМЕНТЫ</span><span>{{ documents }}</span></div>
      <div class="full-width"><span class="detail-label">ДОСТАВКА</span><span>{{ supplier.deliveryTerms || 'Условия не указаны' }}</span><span v-if="supplier.deliveryRegions.length" class="muted regions">{{ supplier.deliveryRegions.map(r => r.name).join(' · ') }}</span></div>
    </div>
    <div v-if="categories.length" class="category-list"><span class="detail-label">{{ selectedCategory ? 'ДРУГИЕ КАТЕГОРИИ' : 'КАТЕГОРИИ ПОСТАВЩИКА' }}</span><span class="category-tag" v-for="category in categories" :key="category.slug">{{ category.name }}</span></div>
    <div class="card-bottom">
      <div class="contacts">
        <a v-if="site" :href="site" target="_blank" rel="noopener noreferrer">{{ supplier.source.name === 'Russia Expo' ? 'Сайт из источника · не проверен ↗' : 'Сайт ↗' }}</a>
        <template v-for="contact in contacts" :key="`${contact.type}-${contact.value}`"><a v-if="contactLink(contact)" :href="contactLink(contact)!" :target="['WEBSITE', 'TELEGRAM'].includes(contact.type) ? '_blank' : undefined" rel="noopener noreferrer">{{ contact.label || contact.value }} ↗</a><span v-else>{{ contact.label ? `${contact.label}: ` : '' }}{{ contact.value }}</span></template>
        <span v-if="!site && !contacts.length" class="muted">Контакты не указаны</span>
      </div>
      <div class="source"><a v-if="sourceLink" :href="sourceLink" target="_blank" rel="noopener noreferrer">{{ supplier.source.name }} ↗</a><span v-else>{{ supplier.source.name }}</span><span> · {{ new Date(supplier.source.collectedAt).toLocaleDateString('ru-RU') }}</span></div>
    </div>
  </article>
</template>

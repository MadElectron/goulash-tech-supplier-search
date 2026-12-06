<script setup lang="ts">
import { computed } from 'vue';
import { authenticated } from '../auth';
import type { Supplier } from '../types';
import {
  contactLink,
  documents,
  isDemo,
  number,
  safeWeb,
  supplierContacts,
  supplierWebsite,
  typeLabels,
} from '../supplier-format';

const props = defineProps<{
  supplier: Supplier;
  selectedCategory: string;
  selected: boolean;
  comparisonFull: boolean;
}>();
const emit = defineEmits<{ toggleCompare: [supplier: Supplier]; hide: [supplier: Supplier] }>();
const categories = computed(() =>
  props.supplier.supplierCategories.filter((c) => c.slug !== props.selectedCategory),
);
const site = computed(() => supplierWebsite(props.supplier));
const contacts = computed(() => supplierContacts(props.supplier));
const contactNames = { PHONE: 'Телефон', EMAIL: 'Email', WEBSITE: 'Сайт', TELEGRAM: 'Telegram' };
const contactEntries = computed(() => {
  const entries = contacts.value.map((contact) => ({ ...contact, href: contactLink(contact) }));
  if (site.value)
    entries.push({
      type: 'WEBSITE',
      value: 'Открыть сайт ↗',
      label: null,
      isPrimary: false,
      href: site.value,
    });
  const priority = { PHONE: 0, EMAIL: 1, WEBSITE: 2, TELEGRAM: 3 };
  return entries.sort((a, b) => priority[a.type] - priority[b.type]);
});
const sourceLink = computed(() =>
  isDemo(props.supplier) ? null : safeWeb(props.supplier.source.url),
);
</script>

<template>
  <article class="supplier-card">
    <div class="card-top">
      <span class="supplier-type"
        ><span class="status-dot"></span>{{ typeLabels[supplier.type] || supplier.type }}</span
      ><span class="location">⌖ {{ supplier.city || 'Город не указан' }}</span>
    </div>
    <div class="title-row">
      <h3>{{ supplier.name }}</h3>
      <button
        type="button"
        class="compare-button"
        :class="{ active: selected }"
        :aria-pressed="selected"
        :disabled="comparisonFull && !selected"
        :title="
          comparisonFull && !selected ? 'Можно сравнить не более трёх поставщиков' : undefined
        "
        @click="emit('toggleCompare', supplier)"
      >
        {{ selected ? '✓ В сравнении' : '+ В сравнение' }}
      </button>
    </div>
    <p v-if="isDemo(supplier)" class="demo-label">Демонстрационные данные</p>
    <div class="offer-list">
      <div v-for="offer in supplier.matchingOffers" :key="offer.id" class="offer-row">
        <span>{{ offer.name }}</span>
        <strong>{{
          offer.priceFrom !== null
            ? `от ${number(offer.priceFrom)} ${offer.priceUnit || ''}`
            : 'Цена не указана'
        }}</strong>
      </div>
      <p v-if="!supplier.matchingOffers.length" class="muted">Предложения не указаны</p>
    </div>
    <div class="details-grid">
      <div>
        <span class="detail-label">МИНИМАЛЬНЫЙ ЗАКАЗ</span
        ><span>{{
          supplier.minOrderValue !== null
            ? `${number(supplier.minOrderValue)} ${supplier.minOrderUnit || ''}`
            : 'Не указан'
        }}</span>
      </div>
      <div>
        <span class="detail-label">ДОКУМЕНТЫ</span><span>{{ documents(supplier) }}</span>
      </div>
      <div class="full-width">
        <span class="detail-label">ДОСТАВКА</span
        ><span>{{ supplier.deliveryTerms || 'Условия не указаны' }}</span
        ><span v-if="supplier.deliveryRegions.length" class="muted regions">{{
          supplier.deliveryRegions.map((r) => r.name).join(' · ')
        }}</span>
      </div>
    </div>
    <div v-if="categories.length" class="category-list">
      <span class="detail-label">{{
        selectedCategory ? 'ДРУГИЕ КАТЕГОРИИ' : 'КАТЕГОРИИ ПОСТАВЩИКА'
      }}</span><span class="category-tag" v-for="category in categories" :key="category.slug">{{
        category.name
      }}</span>
    </div>
    <section class="contact-block" :aria-label="`Контакты: ${supplier.name}`">
      <div class="contact-heading">
        <strong>Связаться</strong><span v-if="contactEntries.length">Требуют проверки</span>
      </div>
      <div class="contacts">
        <template v-for="contact in contactEntries" :key="`${contact.type}-${contact.value}`">
          <div class="contact-row">
            <span>{{ contactNames[contact.type] }}</span><a
              v-if="contact.href"
              :href="contact.href"
              :target="['WEBSITE', 'TELEGRAM'].includes(contact.type) ? '_blank' : undefined"
              rel="noopener noreferrer"
              >{{ contact.label ? `${contact.label}: ` : '' }}{{ contact.value }}</a
            ><span v-else class="contact-value"
              >{{ contact.label ? `${contact.label}: ` : '' }}{{ contact.value }}</span
            >
          </div>
        </template>
        <span v-if="!contactEntries.length" class="muted">Контакты не указаны</span>
      </div>
    </section>
    <div class="card-bottom">
      <div class="source">
        <a v-if="sourceLink" :href="sourceLink" target="_blank" rel="noopener noreferrer"
          >{{ supplier.source.name }} ↗</a
        ><span v-else>{{ supplier.source.name }}</span
        ><span> · {{ new Date(supplier.source.collectedAt).toLocaleDateString('ru-RU') }}</span>
      </div>
      <button
        v-if="authenticated"
        type="button"
        class="hide-button"
        @click="emit('hide', supplier)"
      >
        Скрыть из каталога
      </button>
    </div>
  </article>
</template>

<style scoped>
.hide-button {
  border: 0;
  padding: 6px 0;
  color: #6c7d76;
  background: transparent;
  cursor: pointer;
  font: inherit;
  font-size: 11px;
  text-decoration: underline;
}
.demo-label {
  color: #795d32;
  font-size: 11px;
  margin: -8px 0 12px;
}
.contact-block {
  border: 1px solid #e0eee4;
  border-radius: 9px;
  background: #f7fbf8;
  padding: 12px;
  margin-bottom: 14px;
}
.contact-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
}
.contact-heading strong {
  color: #315d4d;
  font-size: 12px;
}
.contact-heading > span {
  color: #5d7068;
  font-size: 10px;
  font-weight: 500;
}
.contacts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  font-weight: 400;
}
.contact-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  overflow-wrap: anywhere;
}
.contact-row > span:first-child {
  color: #5d7068;
  min-width: 58px;
}
.contact-row a,
.contact-value {
  color: #315d4d;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin: 17px 0 14px;
}
.title-row h3 {
  margin: 0;
}
.compare-button {
  border: 1px solid #dbe8df;
  border-radius: 6px;
  padding: 8px 10px;
  color: #47775b;
  background: #f8fbf9;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.compare-button.active {
  color: #fff;
  background: #315d4d;
  border-color: #315d4d;
}
.compare-button:disabled {
  opacity: 0.5;
}
</style>

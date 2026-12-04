<script setup lang="ts">
import { computed } from 'vue';
import type { Supplier } from '../types';
import { contactLink, documents, isDemo, number, safeWeb, typeLabels } from '../supplier-format';

const props = defineProps<{
  supplier: Supplier;
  selectedCategory: string;
  selected: boolean;
  comparisonFull: boolean;
}>();
const emit = defineEmits<{ toggleCompare: [supplier: Supplier] }>();
const categories = computed(() =>
  props.supplier.supplierCategories.filter((c) => c.slug !== props.selectedCategory),
);
const site = computed(() => safeWeb(props.supplier.website));
const contacts = computed(() =>
  props.supplier.contacts.filter(
    (c) => !(c.type === 'WEBSITE' && site.value && safeWeb(c.value) === site.value),
  ),
);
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
    <div class="card-bottom">
      <div class="contacts">
        <a v-if="site" :href="site" target="_blank" rel="noopener noreferrer"
          >Сайт · требует проверки ↗</a
        >
        <template v-for="contact in contacts" :key="`${contact.type}-${contact.value}`"
          ><a
            v-if="contactLink(contact)"
            :href="contactLink(contact)!"
            :target="['WEBSITE', 'TELEGRAM'].includes(contact.type) ? '_blank' : undefined"
            rel="noopener noreferrer"
            >{{ contact.label || contact.value }} ↗</a
          ><span v-else
            >{{ contact.label ? `${contact.label}: ` : '' }}{{ contact.value }}</span
          ></template
        >
        <span v-if="!site && !contacts.length" class="muted">Контакты не указаны</span>
      </div>
      <div class="source">
        <a v-if="sourceLink" :href="sourceLink" target="_blank" rel="noopener noreferrer"
          >{{ supplier.source.name }} ↗</a
        ><span v-else>{{ supplier.source.name }}</span
        ><span> · {{ new Date(supplier.source.collectedAt).toLocaleDateString('ru-RU') }}</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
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

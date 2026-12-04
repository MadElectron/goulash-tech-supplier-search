<script setup lang="ts">
import { ref, watch } from 'vue';
import type { AvailabilityFilters, Category, Region } from '../types';
import { ElButton, ElCheckbox, ElOption, ElSelect } from 'element-plus';
import { Search } from '@element-plus/icons-vue';

const props = defineProps<{
  availability: AvailabilityFilters;
  resetKey: number;
  category: string;
  regionId: string;
  categories: Category[];
  regions: Region[];
  loading: boolean;
  categoryError: boolean;
  regionError: boolean;
}>();
const emit = defineEmits<{
  'update:category': [string];
  'update:availability': [AvailabilityFilters];
  'update:regionId': [string];
  search: [];
  reset: [];
  retryCategories: [];
  retryRegions: [];
}>();
const details = ref<HTMLDetailsElement | null>(null);
watch(
  () => props.resetKey,
  () => {
    if (details.value) details.value.open = false;
  },
);
/** Обновляет один из дополнительных фильтров. */
function updateAvailability(key: keyof AvailabilityFilters, value: string | number | boolean) {
  emit('update:availability', { ...props.availability, [key]: value === true });
}
</script>

<template>
  <form class="search-panel" @submit.prevent="emit('search')">
    <div class="search-field">
      <label id="category-label" for="category">Категория товара</label>
      <ElSelect
        id="category"
        aria-labelledby="category-label"
        placeholder="Все категории"
        filterable
        no-match-text="Ничего не найдено"
        :model-value="category"
        :disabled="categoryError"
        @update:model-value="emit('update:category', $event)"
      >
        <ElOption label="Все категории" value="" />
        <ElOption
          v-for="item in categories"
          :key="item.slug"
          :label="item.name"
          :value="item.slug"
        />
      </ElSelect>
      <button
        v-if="categoryError"
        type="button"
        class="text-button error-text"
        @click="emit('retryCategories')"
      >
        Не удалось загрузить категории · Повторить
      </button>
    </div>
    <div class="search-field">
      <label id="region-label" for="region">Регион доставки</label>
      <ElSelect
        id="region"
        aria-labelledby="region-label"
        placeholder="Все регионы"
        filterable
        no-match-text="Ничего не найдено"
        :model-value="regionId"
        :disabled="regionError"
        @update:model-value="emit('update:regionId', $event)"
      >
        <ElOption label="Все регионы" value="" />
        <ElOption v-for="item in regions" :key="item.id" :label="item.name" :value="item.id" />
      </ElSelect>
      <button
        v-if="regionError"
        type="button"
        class="text-button error-text"
        @click="emit('retryRegions')"
      >
        Не удалось загрузить регионы · Повторить
      </button>
    </div>
    <div class="search-actions">
      <ElButton
        class="search-submit"
        type="primary"
        native-type="submit"
        :loading="loading"
        :disabled="categoryError || regionError"
        :icon="Search"
        >Найти поставщиков</ElButton
      >
      <ElButton class="search-reset" text native-type="button" @click="emit('reset')"
        >Сбросить</ElButton
      >
    </div>
    <details ref="details" class="availability">
      <summary>
        Дополнительные фильтры
        <span v-if="Object.values(availability).some(Boolean)">· выбраны</span>
      </summary>
      <fieldset class="availability-options" aria-label="Наличие данных">
        <ElCheckbox
          :model-value="availability.hasContacts"
          @update:model-value="updateAvailability('hasContacts', $event)"
          >Есть телефон или email</ElCheckbox
        >
        <ElCheckbox
          :model-value="availability.hasPrice"
          @update:model-value="updateAvailability('hasPrice', $event)"
          >Есть цена</ElCheckbox
        >
        <ElCheckbox
          :model-value="availability.hasDelivery"
          @update:model-value="updateAvailability('hasDelivery', $event)"
          >Есть доставка</ElCheckbox
        >
        <ElCheckbox
          :model-value="availability.hasDocuments"
          @update:model-value="updateAvailability('hasDocuments', $event)"
          >Есть документы</ElCheckbox
        >
      </fieldset>
    </details>
  </form>
</template>

<style scoped>
.availability {
  grid-column: 1 / -1;
  font-size: 13px;
  color: #46625c;
}
.availability summary {
  cursor: pointer;
  width: fit-content;
}
.availability summary span {
  color: #16836a;
}
.availability-options {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
  border: 0;
  margin: 10px 0 0;
  padding: 0;
}
.availability-options :deep(.el-checkbox) {
  margin-right: 0;
}
</style>

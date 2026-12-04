<script setup lang="ts">
import type { Category, Region } from '../types';
import { ElButton, ElOption, ElSelect } from 'element-plus';
import { Search } from '@element-plus/icons-vue';

defineProps<{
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
  'update:regionId': [string];
  search: [];
  reset: [];
  retryCategories: [];
  retryRegions: [];
}>();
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
  </form>
</template>

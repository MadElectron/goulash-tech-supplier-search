<script setup lang="ts">
import type { Category, Region } from '../types';

defineProps<{ category: string; regionId: string; categories: Category[]; regions: Region[]; loading: boolean; categoryError: boolean; regionError: boolean }>();
const emit = defineEmits<{ 'update:category': [string]; 'update:regionId': [string]; search: []; reset: []; retryCategories: []; retryRegions: [] }>();
</script>

<template>
  <form class="search-panel" @submit.prevent="emit('search')">
    <div class="search-field">
      <label for="category">Категория товара</label>
      <select id="category" :value="category" :disabled="categoryError" @change="emit('update:category', ($event.target as HTMLSelectElement).value)">
        <option value="">Все категории</option>
        <option v-for="item in categories" :key="item.slug" :value="item.slug">{{ item.name }}</option>
      </select>
      <button v-if="categoryError" type="button" class="text-button error-text" @click="emit('retryCategories')">Не удалось загрузить категории · Повторить</button>
    </div>
    <div class="search-field">
      <label for="region">Регион доставки</label>
      <select id="region" :value="regionId" :disabled="regionError" @change="emit('update:regionId', ($event.target as HTMLSelectElement).value)">
        <option value="">Все регионы</option>
        <option v-for="item in regions" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <button v-if="regionError" type="button" class="text-button error-text" @click="emit('retryRegions')">Не удалось загрузить регионы · Повторить</button>
    </div>
    <div class="search-actions">
      <button class="primary-button" type="submit" :disabled="loading || categoryError || regionError">Найти поставщиков <span aria-hidden="true">↗</span></button>
      <button class="text-button reset" type="button" @click="emit('reset')">Сбросить</button>
    </div>
  </form>
</template>

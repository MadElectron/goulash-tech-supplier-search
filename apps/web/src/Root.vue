<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import CollectionNotification from './components/CollectionNotification.vue';

// Загружаем код страницы только при переходе на соответствующий адрес.
const App = defineAsyncComponent(() => import('./App.vue'));
const ImportPage = defineAsyncComponent(() => import('./ImportPage.vue'));
const ReviewPage = defineAsyncComponent(() => import('./ReviewPage.vue'));
const HiddenPage = defineAsyncComponent(() => import('./HiddenPage.vue'));
const AuthGate = defineAsyncComponent(() => import('./components/AuthGate.vue'));
const path = window.location.pathname;
</script>
<template>
  <CollectionNotification />
  <AuthGate v-if="path === '/import' || path === '/review' || path === '/hidden'"
    ><ReviewPage v-if="path === '/review'" /><HiddenPage
      v-else-if="path === '/hidden'" /><ImportPage v-else
  /></AuthGate>
  <App v-else />
</template>

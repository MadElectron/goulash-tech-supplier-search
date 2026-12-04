<script setup lang="ts">
import App from './App.vue';
import ImportPage from './ImportPage.vue';
import ReviewPage from './ReviewPage.vue';
import AuthGate from './components/AuthGate.vue';
const path = window.location.pathname;
</script>
<template>
  <AuthGate v-if="path === '/import' || path === '/review'"><ReviewPage v-if="path === '/review'" /><ImportPage v-else /></AuthGate>
  <App v-else />
</template>

<script setup lang="ts">
import { ElDropdown, ElDropdownItem, ElDropdownMenu } from 'element-plus';
import { ArrowDown } from '@element-plus/icons-vue';
import { onMounted } from 'vue';
import { authenticated, checkSession, logout } from '../auth';

/** Обновляет состояние сессии, не блокируя публичные страницы при недоступности API. */
async function refreshSession() {
  try {
    await checkSession();
  } catch {
    // Публичный каталог остаётся доступным; проверку можно повторить при открытии меню.
  }
}

onMounted(refreshSession);
/** Завершает сессию и возвращает пользователя на главную страницу. */
async function exit() {
  try {
    await logout();
    window.location.assign('/');
  } catch {
    window.alert('Не удалось выйти. Повторите попытку.');
  }
}
</script>

<template>
  <nav aria-label="Инструменты">
    <ElDropdown
      trigger="click"
      placement="bottom-end"
      @visible-change="(visible: boolean) => visible && refreshSession()"
    >
      <button class="tools-trigger" type="button">
        Инструменты <ArrowDown aria-hidden="true" />
      </button>
      <template #dropdown>
        <ElDropdownMenu>
          <ElDropdownItem><a href="/import">Импорт</a></ElDropdownItem>
          <ElDropdownItem><a href="/review">Ручная проверка</a></ElDropdownItem>
          <ElDropdownItem v-if="authenticated" divided @click="exit">Выйти</ElDropdownItem>
        </ElDropdownMenu>
      </template>
    </ElDropdown>
  </nav>
</template>

<style scoped>
.tools-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid #dce8e1;
  border-radius: 6px;
  background: #fff;
  color: #315d4d;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.tools-trigger:hover {
  background: #f3f8f5;
  border-color: #b8d3c3;
}
.tools-trigger svg {
  width: 12px;
  height: 12px;
}
a {
  display: block;
  width: 100%;
  color: inherit;
  text-decoration: none;
}
</style>

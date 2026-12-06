<script setup lang="ts">
import { ElDropdown, ElDropdownItem, ElDropdownMenu } from 'element-plus';
import { ArrowDown, UserFilled } from '@element-plus/icons-vue';
import { onMounted } from 'vue';
import { authenticated, checkSession, logout, logoutInProgress } from '../auth';

/** Обновляет состояние сессии, не блокируя публичные страницы при недоступности API. */
async function refreshSession() {
  try {
    await checkSession();
  } catch {
    // Публичный каталог остаётся доступным; проверку можно повторить при открытии меню.
  }
}

/** Повторно проверяет сессию при открытии меню. */
function onMenuVisibilityChange(visible: boolean) {
  if (visible) void refreshSession();
}

onMounted(refreshSession);
/** Завершает сессию и возвращает пользователя на главную страницу. */
async function exit() {
  if (logoutInProgress.value) return;
  logoutInProgress.value = true;
  try {
    await logout();
    window.location.assign('/');
  } catch {
    logoutInProgress.value = false;
    window.alert('Не удалось выйти. Повторите попытку.');
  }
}
</script>

<template>
  <nav class="tools-nav" aria-label="Инструменты">
    <span v-if="authenticated" class="auth-status" role="status">
      <UserFilled aria-hidden="true" /> Вы вошли
    </span>
    <ElDropdown trigger="click" placement="bottom-end" @visible-change="onMenuVisibilityChange">
      <button class="tools-trigger" type="button">
        Инструменты <ArrowDown aria-hidden="true" />
      </button>
      <template #dropdown>
        <ElDropdownMenu>
          <ElDropdownItem><a href="/import">Импорт</a></ElDropdownItem>
          <ElDropdownItem><a href="/review">Ручная проверка</a></ElDropdownItem>
          <ElDropdownItem v-if="authenticated"
            ><a href="/hidden">Скрытые поставщики</a></ElDropdownItem
          >
          <ElDropdownItem v-if="authenticated" divided @click="exit">Выйти</ElDropdownItem>
        </ElDropdownMenu>
      </template>
    </ElDropdown>
  </nav>
</template>

<style scoped>
.tools-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}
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
.auth-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #315d4d;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
}
.auth-status svg {
  width: 15px;
  height: 15px;
  flex: none;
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
@media (max-width: 600px) {
  .tools-nav {
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
  }
  .auth-status {
    font-size: 10px;
  }
  .auth-status svg {
    width: 12px;
    height: 12px;
  }
}
</style>

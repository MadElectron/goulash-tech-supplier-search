<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ElButton, ElInput } from 'element-plus';
import { authenticated, checkSession, login, logoutInProgress } from '../auth';
const loading = ref(true),
  busy = ref(false),
  password = ref(''),
  error = ref('');
/** Проверяет наличие сессии перед показом служебной страницы. */
async function verify() {
  loading.value = true;
  error.value = '';
  try {
    await checkSession();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Ошибка соединения';
  } finally {
    loading.value = false;
  }
}
/** Отправляет пароль формы и показывает ошибку входа при неудаче. */
async function submit() {
  if (busy.value || !password.value) return;
  busy.value = true;
  error.value = '';
  try {
    await login(password.value);
    password.value = '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Не удалось войти';
  } finally {
    busy.value = false;
  }
}
onMounted(verify);
</script>
<template>
  <slot v-if="authenticated || logoutInProgress" />
  <main v-else class="auth-shell">
    <a href="/" class="home">← Goulash.tech</a>
    <section class="card" aria-labelledby="login-heading">
      <h1 id="login-heading">Вход в инструменты</h1>
      <p>Для импорта и проверки поставщиков введите пароль.</p>
      <p v-if="loading" role="status">Проверяем вход…</p>
      <form v-else @submit.prevent="submit">
        <label for="admin-password">Пароль</label>
        <ElInput
          id="admin-password"
          v-model="password"
          type="password"
          autocomplete="current-password"
          show-password
          :disabled="busy"
        />
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <ElButton type="primary" native-type="submit" :loading="busy" :disabled="!password"
          >Войти</ElButton
        >
      </form>
    </section>
  </main>
</template>
<style scoped>
.auth-shell {
  max-width: 510px;
  margin: 0 auto;
  padding: 30px 24px;
}
.home {
  color: inherit;
  font-size: 20px;
  font-weight: 700;
  text-decoration: none;
}
.card {
  background: white;
  border: 1px solid #dbe7df;
  border-radius: 18px;
  padding: 28px;
  margin-top: 72px;
}
h1 {
  margin: 0 0 12px;
  font-size: 28px;
}
p {
  color: #63746b;
}
label {
  display: block;
  font-weight: 600;
  margin: 24px 0 8px;
}
.el-button {
  margin-top: 20px;
}
.error {
  color: #a4372b;
}
</style>

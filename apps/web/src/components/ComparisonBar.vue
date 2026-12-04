<script setup lang="ts">
import { ElButton } from 'element-plus';
import type { Supplier } from '../types';
defineProps<{ suppliers: Supplier[] }>();
const emit = defineEmits<{ remove: [id: string]; clear: []; open: [] }>();
</script>

<template>
  <aside
    v-if="suppliers.length"
    class="compare-bar"
    aria-label="Выбранные поставщики"
    aria-live="polite"
  >
    <div class="bar-inner">
      <div class="bar-heading">
        <strong>Сравнение</strong><span>{{ suppliers.length }} из 3</span>
      </div>
      <div class="selected-list">
        <span v-for="supplier in suppliers" :key="supplier.id" class="selected-item"
          >{{ supplier.name
          }}<button
            type="button"
            :aria-label="`Убрать ${supplier.name} из сравнения`"
            @click="emit('remove', supplier.id)"
          >
            ×
          </button></span
        >
      </div>
      <div class="bar-actions">
        <span v-if="suppliers.length < 2" class="hint">Выберите ещё поставщика</span
        ><span v-else-if="suppliers.length === 3" class="hint">Максимум — 3 поставщика</span
        ><ElButton text @click="emit('clear')">Очистить</ElButton
        ><ElButton type="primary" :disabled="suppliers.length < 2" @click="emit('open')"
          >Сравнить</ElButton
        >
      </div>
    </div>
  </aside>
</template>

<style scoped>
.compare-bar {
  position: fixed;
  z-index: 20;
  bottom: 0;
  left: 0;
  right: 0;
  background: #fff;
  border-top: 1px solid #dce8e1;
  box-shadow: 0 -8px 30px #29444412;
}
.bar-inner {
  max-width: 1120px;
  margin: auto;
  padding: 14px 24px;
  display: flex;
  gap: 18px;
  align-items: center;
}
.bar-heading {
  display: flex;
  flex-direction: column;
  gap: 3px;
  white-space: nowrap;
  font-size: 13px;
}
.bar-heading span,
.hint {
  color: #71877a;
  font-size: 11px;
}
.selected-list {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}
.selected-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #edf5f0;
  color: #315d4d;
  font-size: 11px;
  overflow-wrap: anywhere;
}
.selected-item button {
  border: 0;
  background: transparent;
  color: #567363;
  font-size: 18px;
  line-height: 1;
  padding: 0 2px;
}
.bar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.bar-actions .el-button + .el-button {
  margin-left: 0;
}
@media (max-width: 760px) {
  .bar-inner {
    flex-wrap: wrap;
    gap: 10px;
    padding: 12px 16px;
  }
  .selected-list {
    flex: 1 1 60%;
  }
  .bar-actions {
    width: 100%;
    justify-content: flex-end;
  }
  .hint {
    margin-right: auto;
  }
}
</style>

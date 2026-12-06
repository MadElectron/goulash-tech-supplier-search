<script setup lang="ts">
import { ElButton, ElDialog } from 'element-plus';
import type { Supplier } from '../types';
import {
  contactLink,
  documents,
  isDemo,
  number,
  safeWeb,
  supplierContacts,
  supplierWebsite,
  typeLabels,
} from '../supplier-format';
defineProps<{ modelValue: boolean; suppliers: Supplier[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; remove: [id: string] }>();
</script>

<template>
  <ElDialog
    :model-value="modelValue"
    title="Сравнение поставщиков"
    width="min(1100px, 95vw)"
    class="compare-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p class="intro">Сопоставьте условия и проверьте сведения в источнике перед обращением.</p>
    <div class="table-scroll" tabindex="0" role="region" aria-label="Таблица сравнения поставщиков">
      <table>
        <thead>
          <tr>
            <th scope="col">Поставщик</th>
            <th v-for="supplier in suppliers" :key="supplier.id" scope="col">
              <div class="supplier-heading">
                <strong>{{ supplier.name }}</strong><button
                  type="button"
                  :aria-label="`Убрать ${supplier.name} из сравнения`"
                  @click="emit('remove', supplier.id)"
                >
                  ×
                </button>
              </div>
              <span v-if="isDemo(supplier)" class="demo">Демонстрационные данные</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Тип и город</th>
            <td v-for="s in suppliers" :key="s.id">
              {{ typeLabels[s.type] || s.type }}<br />{{ s.city || 'Город не указан' }}
            </td>
          </tr>
          <tr>
            <th scope="row">Предложения и цена</th>
            <td v-for="s in suppliers" :key="s.id">
              <div v-for="offer in s.matchingOffers" :key="offer.id" class="offer">
                <span>{{ offer.name }}</span><strong>{{
                  offer.priceFrom !== null
                    ? `от ${number(offer.priceFrom)} ${offer.priceUnit || ''}`
                    : 'Цена не указана'
                }}</strong>
              </div>
              <span v-if="!s.matchingOffers.length" class="muted">Нет данных</span>
            </td>
          </tr>
          <tr>
            <th scope="row">Минимальный заказ</th>
            <td v-for="s in suppliers" :key="s.id">
              {{
                s.minOrderValue !== null
                  ? `${number(s.minOrderValue)} ${s.minOrderUnit || ''}`
                  : 'Нет данных'
              }}
            </td>
          </tr>
          <tr>
            <th scope="row">Доставка</th>
            <td v-for="s in suppliers" :key="s.id">
              {{ s.deliveryTerms || 'Нет данных об условиях'
              }}<span v-if="s.deliveryRegions.length" class="subtext">{{
                s.deliveryRegions.map((r) => r.name).join(' · ')
              }}</span>
            </td>
          </tr>
          <tr>
            <th scope="row">Документы</th>
            <td v-for="s in suppliers" :key="s.id">{{ documents(s) }}</td>
          </tr>
          <tr>
            <th scope="row">Контакты</th>
            <td v-for="s in suppliers" :key="s.id">
              <a
                v-if="supplierWebsite(s)"
                :href="supplierWebsite(s) ?? undefined"
                target="_blank"
                rel="noopener noreferrer"
                >Сайт · требует проверки ↗</a
              ><template
                v-for="contact in supplierContacts(s)"
                :key="`${contact.type}-${contact.value}`"
                ><a
                  v-if="
                    contactLink(contact) &&
                    !(contact.type === 'WEBSITE' && safeWeb(contact.value) === supplierWebsite(s))
                  "
                  :href="contactLink(contact) ?? undefined"
                  :target="['WEBSITE', 'TELEGRAM'].includes(contact.type) ? '_blank' : undefined"
                  rel="noopener noreferrer"
                  >{{ contact.label ? `${contact.label}: ` : '' }}{{ contact.value }} ↗</a
                ><span v-else-if="!contactLink(contact)"
                  >{{ contact.label ? `${contact.label}: ` : '' }}{{ contact.value }}</span
                ></template
              ><span v-if="!supplierWebsite(s) && !supplierContacts(s).length" class="muted"
                >Нет данных</span
              >
              <span v-if="supplierWebsite(s) || supplierContacts(s).length" class="subtext"
                >Контакты требуют проверки</span
              >
            </td>
          </tr>
          <tr>
            <th scope="row">Источник</th>
            <td v-for="s in suppliers" :key="s.id">
              <a
                v-if="!isDemo(s) && safeWeb(s.source.url)"
                :href="safeWeb(s.source.url) ?? undefined"
                target="_blank"
                rel="noopener noreferrer"
                >{{ s.source.name }} ↗</a
              ><span v-else>{{ s.source.name }}</span
              ><span class="subtext">{{
                new Date(s.source.collectedAt).toLocaleDateString('ru-RU')
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <template #footer
      ><ElButton @click="emit('update:modelValue', false)">Закрыть</ElButton></template
    >
  </ElDialog>
</template>

<style scoped>
.intro {
  margin: 0 0 18px;
  color: #71877a;
  font-size: 13px;
}
.table-scroll {
  overflow-x: auto;
  border: 1px solid #e4eee8;
  border-radius: 9px;
}
table {
  width: 100%;
  min-width: 670px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
  font-size: 12px;
  line-height: 1.55;
  color: #425b4e;
}
th,
td {
  padding: 15px;
  border-bottom: 1px solid #eaf0ed;
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
}
thead th {
  background: #f4f9f5;
  color: #253e30;
}
th:first-child {
  width: 145px;
  position: sticky;
  left: 0;
  z-index: 1;
  background: #f8fbf9;
  color: #687f71;
}
thead th:first-child {
  z-index: 2;
  background: #f4f9f5;
}
tbody tr:last-child th,
tbody tr:last-child td {
  border-bottom: 0;
}
.supplier-heading {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 14px;
}
.supplier-heading button {
  border: 0;
  padding: 0 3px;
  background: transparent;
  color: #71877a;
  font-size: 19px;
  line-height: 1;
}
.demo {
  display: inline-block;
  margin-top: 6px;
  font-size: 10px;
  color: #8a7444;
}
.offer + .offer {
  margin-top: 12px;
}
.offer span,
.offer strong,
td a,
.subtext {
  display: block;
}
.offer strong {
  margin-top: 3px;
  color: #315d4d;
}
.subtext,
.muted {
  color: #82978a;
  margin-top: 5px;
}
td a {
  color: #477d5c;
  margin-bottom: 5px;
}
@media (max-width: 760px) {
  th:first-child {
    width: 105px;
  }
  th,
  td {
    padding: 12px 9px;
  }
}
</style>

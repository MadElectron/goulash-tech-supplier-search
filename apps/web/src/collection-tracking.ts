export const collectionKey = 'russia-expo-pending-job';
export const collectionStartedEvent = 'russia-expo-started';
// sessionStorage сохраняет ID между переходами в этой вкладке, но не между разными вкладками.
let fallbackId: string | null = null;
let announcedId: string | null = null;
const announcementKey = 'russia-expo-announced-job';
/** Возвращает идентификатор запущенного сбора для текущей вкладки. */
export function pendingCollection() {
  try {
    return sessionStorage.getItem(collectionKey) || fallbackId;
  } catch {
    return fallbackId;
  }
}
/** Сохраняет или удаляет идентификатор сбора в памяти и sessionStorage. */
export function rememberCollection(id: string | null) {
  fallbackId = id;
  try {
    if (id) sessionStorage.setItem(collectionKey, id);
    else sessionStorage.removeItem(collectionKey);
  } catch {
    /* Continue while this page remains open. */
  }
}
/** Запоминает новый сбор и оповещает глобальный компонент уведомлений. */
export function collectionStarted(id: string) {
  rememberCollection(id);
  window.dispatchEvent(new CustomEvent(collectionStartedEvent, { detail: id }));
}

/** Возвращает true, если уведомление о запуске уже показывалось в этой вкладке. */
export function collectionAnnounced(id: string) {
  try {
    return sessionStorage.getItem(announcementKey) === id || announcedId === id;
  } catch {
    return announcedId === id;
  }
}
/** Запоминает показ уведомления при переходах между страницами вкладки. */
export function markCollectionAnnounced(id: string) {
  announcedId = id;
  try {
    sessionStorage.setItem(announcementKey, id);
  } catch {
    /* Работает до перезагрузки страницы. */
  }
}

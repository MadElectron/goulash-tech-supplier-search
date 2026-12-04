export const collectionKey = 'russia-expo-pending-job';
export const collectionStartedEvent = 'russia-expo-started';
// sessionStorage сохраняет ID между переходами в этой вкладке, но не между разными вкладками.
let fallbackId: string | null = null;
export function pendingCollection() {
  try {
    return sessionStorage.getItem(collectionKey) || fallbackId;
  } catch {
    return fallbackId;
  }
}
export function rememberCollection(id: string | null) {
  fallbackId = id;
  try {
    if (id) sessionStorage.setItem(collectionKey, id);
    else sessionStorage.removeItem(collectionKey);
  } catch {
    /* Continue while this page remains open. */
  }
}
export function collectionStarted(id: string) {
  rememberCollection(id);
  window.dispatchEvent(new CustomEvent(collectionStartedEvent, { detail: id }));
}

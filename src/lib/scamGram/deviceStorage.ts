// Settings shared by this browser's tabs and workers, independent of Telegram account storage.
export function openDeviceStorage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('scamgram-device', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('settings');
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      open.onsuccess = () => open.result.close();
      reject(new Error('Device storage is busy'));
    };
    open.onsuccess = () => resolve(open.result);
  });
}

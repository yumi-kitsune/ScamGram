export type ApiCredentials = {id: number, hash: string};

export function parseApiId(value: unknown): number | undefined {
  if(typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value.trim()))) return;
  const id = Number(value);
  if(Number.isInteger(id) && id > 0 && id <= 0x7fffffff) return id;
}

export function parseApiHash(value: unknown): string | undefined {
  if(typeof value !== 'string') return;
  const hash = value.trim();
  if(/^[a-f\d]{32}$/i.test(hash)) return hash.toLowerCase();
}

// A device-wide pair must be readable by both the setup page and MTProto workers, including a service worker.
// Keep this database independent of Telegram sessions so logging out does not require another portal visit.
async function accessCredentials(value?: ApiCredentials): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('scamgram-device', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('settings');
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      open.onsuccess = () => open.result.close();
      reject(new Error('Device storage is busy'));
    };
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('settings', value ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('settings');
      const key = 'telegramApiCredentials';
      const request = value ? store.put(value, key) : store.get(key);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || new Error('Device storage is unavailable'));
    });
  } finally {
    db.close();
  }
}

export async function readApiCredentials(): Promise<ApiCredentials | undefined> {
  const value = await accessCredentials();
  if(!value || typeof value !== 'object' || !('id' in value) || !('hash' in value)) return;
  const id = parseApiId(value.id);
  const hash = parseApiHash(value.hash);
  if(id && hash) return {id, hash};
}

export async function saveApiCredentials(rawId: string, rawHash: string) {
  const id = parseApiId(rawId);
  const hash = parseApiHash(rawHash);
  if(!id || !hash) throw new Error('Invalid Telegram API credentials');
  const pair = {id, hash};
  await accessCredentials(pair);
  return pair;
}

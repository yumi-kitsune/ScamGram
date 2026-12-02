import {openDeviceStorage} from '@lib/scamGram/deviceStorage';
import '@components/scamGram/syncNotice.scss';

const statusUrl = 'https://raw.githubusercontent.com/yumi-kitsune/ScamGram/scamgram-sync-status/status.json';
const week = 7 * 24 * 60 * 60 * 1000;

async function claimNotice() {
  const db = await openDeviceStorage();
  try {
    // Read and reserve the timestamp in one transaction, even if two tabs open simultaneously.
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite');
      const store = tx.objectStore('settings');
      const key = 'lastUpstreamNotice';
      const read = store.get(key);
      let due = false;
      read.onsuccess = () => {
        const now = Date.now();
        due = typeof read.result !== 'number' || now - read.result >= week;
        if(due) store.put(now, key);
      };
      tx.oncomplete = () => resolve(due);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function checkSyncNotice() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(statusUrl, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal
    });
    if(!response.ok || (await response.json())?.paused !== true || !await claimNotice()) return;
    const notice = document.createElement('aside');
    notice.className = 'scamgram-sync-notice';
    const message = document.createElement('span');
    message.setAttribute('role', 'status');
    message.textContent = 'ScamGram’s updates from Telegram Web K are paused. This version may be out of date.';
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'Dismiss';
    dismiss.onclick = () => notice.remove();
    notice.append(message, dismiss);
    document.body.append(notice);
  } catch(err) {
    // An unavailable status or browser storage must not interfere with opening ScamGram.
  } finally {
    clearTimeout(timer);
  }
}

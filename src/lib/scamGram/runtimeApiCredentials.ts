import App from '@config/app';
import {readApiCredentials, type ApiCredentials} from '@lib/scamGram/apiCredentials';

let credentials: ApiCredentials | undefined;
let reading: Promise<ApiCredentials | undefined> | undefined;

function getRuntimeApiCredentials() {
  if(!credentials) throw new Error('Set up your Telegram API credentials before connecting.');
  return credentials;
}

// Override the shared App object in this window or worker. Upstream tools that use App directly keep their config.
export function usePersonalApiCredentials() {
  Object.defineProperties(App, {
    id: {configurable: true, enumerable: false, get: () => getRuntimeApiCredentials().id},
    hash: {configurable: true, enumerable: false, get: () => getRuntimeApiCredentials().hash}
  });
}

export function setRuntimeApiCredentials(next: ApiCredentials | undefined) {
  const changed = !!credentials && (credentials.id !== next?.id || credentials.hash !== next?.hash);
  credentials = next;
  getRuntimeApiCredentials();
  return changed;
}

// Each tab hands over the state of four accounts. They all use the same locally stored API application.
export async function loadRuntimeApiCredentials() {
  reading ??= readApiCredentials().finally(() => { reading = undefined; });
  return setRuntimeApiCredentials(await reading);
}

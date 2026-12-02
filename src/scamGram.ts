import {IS_POPUP_SANDBOX, IS_WIDGET_SANDBOX} from '@config/debug';
import {checkSyncNotice} from '@components/scamGram/syncNotice';
import {readApiCredentials, saveApiCredentials} from '@lib/scamGram/apiCredentials';
import {setRuntimeApiCredentials, usePersonalApiCredentials} from '@lib/scamGram/runtimeApiCredentials';

async function start() {
  usePersonalApiCredentials();
  // Only the development fixture pages enter without credentials. The production entry always checks.
  const fixture = (import.meta.env.DEV && IS_POPUP_SANDBOX) ||
    ((import.meta.env.DEV || import.meta.env.VITE_PREVIEW) && IS_WIDGET_SANDBOX);
  if(!fixture) {
    const url = new URL(location.href);
    if(url.origin === 'https://yumi-kitsune.github.io' && url.pathname.startsWith('/ScamGram/')) void checkSyncNotice();
    const edit = url.searchParams.get('apiSetup') === '1';
    let credentials = await readApiCredentials().catch((): undefined => undefined);
    if(edit || !credentials) {
      const {showTelegramApiSetup} = await import('@components/scamGram/telegramApiSetup');
      await showTelegramApiSetup(async(id, hash) => {
        credentials = await saveApiCredentials(id, hash);
      });
      if(edit) {
        url.searchParams.delete('apiSetup');
        history.replaceState(history.state, '', url);
      }
    }
    setRuntimeApiCredentials(credentials);
  }
  // Importing the ordinary client starts workers and session restoration. Do this only after the IDB commit.
  await import('./index');
}

void start().catch(() => {
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'ScamGram couldn’t load. Try again';
  retry.onclick = () => location.reload();
  document.body.append(retry);
});

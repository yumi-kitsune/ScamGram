import {readApiCredentials, saveApiCredentials} from '@lib/scamGram/apiCredentials';

// Only Vite's Playwright server loads this entry. The legacy UI fixtures start with a configured client.
async function startFixture() {
  if(!new URLSearchParams(location.search).has('firstVisitTest') && !await readApiCredentials()) {
    await saveApiCredentials('123456789', 'a'.repeat(32));
  }
  await import('@/scamGram');
}

void startFixture();

import {expect, test, type BrowserContext} from '@playwright/test';

const apiId = '123456789';
const apiHash = 'b'.repeat(32);
const entry = './?firstVisitTest=1&noWorker=1&noServiceWorker=1';
const portalURL = 'https://my.telegram.org/apps';
const feedURL = 'https://countersign.chat/api/scammer_ids_v2.json';

// The normal sign-in page may try to fetch a QR token. Keep all verification on this device.
async function isolateNetwork(context: BrowserContext, baseURL: string | undefined) {
  if(!baseURL) throw new Error('The API setup fixture needs a local server URL');
  const app = new URL(baseURL);
  const external: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if(new URL(url).origin === app.origin) return route.continue();
    external.push(url);
    if(url === portalURL) return route.fulfill({contentType: 'text/html', body: '<title>Telegram portal fixture</title>'});
    if(url === feedURL) return route.fulfill({json: {generated_at: 1, count: 0, data: {}}});
    return route.abort();
  });
  await context.routeWebSocket('**/*', (socket) => {
    // Vite's own socket is local to the fixture server.
    if(new URL(socket.url()).host === app.host) {
      socket.connectToServer();
      return;
    }
    external.push(socket.url());
    socket.close();
  });
  return external;
}

test.use({serviceWorkers: 'block'});

test('the portal opens in another tab and the setup works with a keyboard', async({page, context, baseURL}) => {
  const external = await isolateNetwork(context, baseURL);
  await page.addInitScript(() => {
    for(const name of ['Worker', 'SharedWorker'] as const) {
      const NativeWorker = window[name];
      if(!NativeWorker) continue;
      Object.defineProperty(window, name, {value: function(url: string | URL, options?: WorkerOptions) {
        // The browser support check probes module workers with an invalid URL that cannot start a worker.
        if(!URL.canParse(url, document.baseURI)) return new NativeWorker(url, options);
        document.documentElement.dataset.unexpectedWorker = name;
        throw new Error('A worker started before credential setup');
      }});
    }
  });
  await page.goto('./?firstVisitTest=1');
  const title = page.getByRole('heading', {level: 1, name: 'Set up ScamGram'});
  await expect(title).toBeVisible();
  const why = page.getByRole('button', {name: 'Why do you need this?'});
  await why.press('Enter');
  await expect(why).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText(/we welcome community review/i)).toBeVisible();
  await why.press('Space');
  await expect(why).toHaveAttribute('aria-expanded', 'false');
  expect(await page.locator('html').getAttribute('data-unexpected-worker')).toBeNull();
  expect(external).toEqual([]);

  const link = page.getByRole('link', {name: 'Open Telegram developer portal'});
  await expect(link).toHaveAttribute('href', portalURL);
  await expect(link).toHaveAttribute('target', '_blank');
  const [portal] = await Promise.all([context.waitForEvent('page'), link.press('Enter')]);
  await expect(portal).toHaveURL(portalURL);
  expect(await portal.evaluate(() => window.opener === null)).toBe(true);
  await portal.close();
  await expect(page.getByRole('heading', {name: 'Enter your API credentials'})).toBeFocused();

  const id = page.getByLabel('API ID', {exact: true});
  const hash = page.getByLabel('API hash', {exact: true});
  const save = page.getByRole('button', {name: 'Save and continue'});
  await save.click();
  await expect(id).toBeFocused();
  await expect(id).toHaveAttribute('aria-invalid', 'true');
  await id.fill(apiId);
  await hash.fill('not-a-hash');
  await save.click();
  await expect(hash).toBeFocused();
  await expect(hash).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', {name: 'Back', exact: true}).click();
  await expect(title).toBeFocused();
  await page.getByRole('button', {name: 'I already have my API credentials'}).click();
  await expect(id).toHaveValue(apiId);
  await expect(hash).toHaveValue('not-a-hash');
  expect(await page.locator('html').getAttribute('data-unexpected-worker')).toBeNull();
  expect(external).toEqual([portalURL]);
});

test('the client can retry a save, remember credentials and change them at sign-in', async({page, context, baseURL}) => {
  const external = await isolateNetwork(context, baseURL);
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, key) {
      if(this.transaction.db.name === 'scamgram-device' && sessionStorage.getItem('failCredentialWrite')) {
        throw new DOMException('Synthetic storage quota', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  });
  await page.goto(entry);
  await page.getByRole('button', {name: 'I already have my API credentials'}).click();
  await page.getByLabel('API ID', {exact: true}).fill(apiId);
  const hash = page.getByLabel('API hash', {exact: true});
  await hash.fill(apiHash);
  await page.evaluate(() => sessionStorage.setItem('failCredentialWrite', '1'));
  const save = page.getByRole('button', {name: 'Save and continue'});
  await save.click();
  await expect(page.getByRole('alert')).toContainText(/save your credentials/i);
  await expect(hash).toHaveValue(apiHash);
  expect(external).toEqual([]);
  await page.evaluate(() => sessionStorage.removeItem('failCredentialWrite'));
  await save.click();
  const signIn = page.locator('#auth-pages').getByRole('heading', {level: 1});
  await expect(signIn).toBeVisible({timeout: 45_000});
  expect(external).toContain(feedURL);
  await page.close();

  const next = await context.newPage();
  await next.goto(entry);
  const nextSignIn = next.locator('#auth-pages').getByRole('heading', {level: 1});
  await expect(nextSignIn).toBeVisible({timeout: 45_000});
  await expect(next.getByRole('heading', {name: 'Set up ScamGram'})).toHaveCount(0);
  await next.getByRole('link', {name: 'Change Telegram API credentials'}).click();
  await expect(next).toHaveURL((url) => url.searchParams.get('apiSetup') === '1');
  await next.getByRole('button', {name: 'I already have my API credentials'}).click();
  const changedHash = 'c'.repeat(32);
  await next.getByLabel('API ID', {exact: true}).fill('98765432');
  await next.getByLabel('API hash', {exact: true}).fill(changedHash);
  await next.getByRole('button', {name: 'Save and continue'}).click();
  await expect(nextSignIn).toBeVisible({timeout: 45_000});
  await expect(next).toHaveURL((url) => !url.searchParams.has('apiSetup'));
  expect(external.some((url) => url.includes(apiHash) || url.includes(changedHash))).toBe(false);
});

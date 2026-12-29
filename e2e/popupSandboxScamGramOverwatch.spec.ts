import {expect, type Page} from '@playwright/test';
import type {OverwatchAction} from '@lib/scamGram/overwatchState';
import {test} from './workerContext';
import {preparePopupSandbox} from './popupSandbox.helpers';

async function useListedAccounts(page: Page) {
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (url, options) => url === 'https://countersign.chat/api/scammer_ids_v2.json' ?
      Promise.resolve(Response.json({generated_at: 1, count: 2, data: {9001: {topic_id: 12}, 9002: {topic_id: 15}}})) :
      fetch(url, options);
  });
}

test('Overwatch keeps queued alerts actionable without taking focus from the editor', async({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  await preparePopupSandbox(page, false, {a11y: true});
  const harness = await page.evaluateHandle(async() => {
    const [{mountOverwatchAlert}, {seedMirror}] = await Promise.all([
      window.e2eImport('/src/components/scamGram/overwatchAlert.ts'),
      window.e2eImport('/src/components/popupSandbox/bootstrapState.ts')
    ]);
    const container = document.getElementById('page-chats')!;
    container.style.display = 'block';
    const field = container.appendChild(document.createElement('textarea'));
    field.setAttribute('aria-label', 'Fixture editor');
    field.focus();
    const peerId = -3141;
    seedMirror('peers', String(peerId), {_: 'chat', id: -peerId, title: 'Group One', pFlags: {}});
    seedMirror('peers', '9001', {_: 'user', id: 9001, first_name: 'Member One', pFlags: {}});
    const alerts = [
      {peerId, userId: 9001, mid: 123, kind: 'message'},
      {peerId, userId: 9002, mid: 234, kind: 'join'}
    ];
    const view = mountOverwatchAlert();
    const update = (error?: 'draft') => {
      if(!alerts.length) return view.destroy();
      view.show(alerts[0], alerts.length, false, error, () => update('draft'), () => {
        alerts.shift();
        update();
      });
    };
    update();
    return view;
  });
  const alert = page.getByRole('complementary', {name: 'Overwatch alert'});
  await expect(page.getByRole('textbox', {name: 'Fixture editor'})).toBeFocused();
  const summary = alert.getByRole('status').first();
  await expect(summary).toContainText('Member One');
  await expect(summary).toContainText('Group One');
  await expect(alert).toContainText('2');

  for(const direction of ['ltr', 'rtl'] as const) {
    await page.evaluate((dir) => window.popupSandbox.setDirection(dir), direction);
    const bounds = (await alert.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  }
  await alert.getByRole('button', {name: 'Address', exact: true}).press('Enter');
  await expect(alert.getByRole('status').last()).toContainText(/draft/i);
  await alert.getByRole('button', {name: 'Dismiss', exact: true}).click();
  await expect(summary).toContainText('9002');
  await expect(summary).toContainText(/joined/i);
  await expect(alert.getByRole('status').last()).toBeEmpty();
  await alert.getByRole('button', {name: 'Dismiss', exact: true}).press('Space');
  await expect(alert).toHaveCount(0);
  await harness.dispose();
});

test('a missing Overwatch trigger stays queued until dismissed, while a lookup failure can be retried', async({page}) => {
  await useListedAccounts(page);
  await preparePopupSandbox(page, false);
  const harness = await page.evaluateHandle(async() => {
    const [{startOverwatch}, {nextOverwatchState}, {getMockManagers, useMockManagers}, {hotReloadGuard}, {getMiddleware}] = await Promise.all([
      window.e2eImport('/src/lib/scamGram/overwatch.ts'), window.e2eImport('/src/lib/scamGram/overwatchState.ts'),
      window.e2eImport('/src/components/popupSandbox/environment.ts'), window.e2eImport('/src/lib/solidjs/hotReloadGuardProvider.tsx'),
      window.e2eImport('/src/helpers/middleware.ts')
    ]);
    const peerId = -31;
    const first = {peerId, mid: 45, userId: 9001, topicId: 12, kind: 'message', date: 1};
    let state = {since: 1, revision: 1, seen: {}, pending: [first, {...first, userId: 9002, topicId: 15, mid: 46}]};
    let attempts = 0;
    const mocks = getMockManagers();
    mocks.override({
      scamGramOverwatch: {update: (action: OverwatchAction) => state = nextOverwatchState(state, action)},
      appMessagesManager: {
        // Both a failed fetch and a confirmed deletion can return no message.
        reloadMessage: (): undefined => { ++attempts; return undefined; },
        isMessageKnownUnavailable: (peer: number, mid: number) => attempts > 1 && peer === peerId && mid === first.mid
      }
    });
    const restore = useMockManagers();
    const oldIm = hotReloadGuard.appImManager;
    hotReloadGuard.appImManager = {managers: mocks.managers, setInnerPeer: async() => {},
      chat: {peerId, managers: mocks.managers, middlewareHelper: getMiddleware()}};
    document.getElementById('page-chats')!.style.display = 'block';
    const stop = startOverwatch();
    return {
      pending: () => state.pending.map((alert) => alert.mid),
      close() { stop(); hotReloadGuard.appImManager = oldIm; restore(); }
    };
  });

  const alert = page.getByRole('complementary', {name: 'Overwatch alert'});
  const address = alert.getByRole('button', {name: 'Address', exact: true});
  const dismiss = alert.getByRole('button', {name: 'Dismiss', exact: true});
  const reason = alert.getByRole('status').last();
  await address.click();
  await expect(reason).toContainText(/try again/i);
  await expect(address).toBeEnabled();
  await address.click();
  await expect(reason).toContainText(/original message.*no longer available/i);
  await expect(address).toBeDisabled();
  await expect(dismiss).toBeEnabled();
  expect(await harness.evaluate((view) => view.pending())).toEqual([45, 46]);
  await dismiss.click();
  await expect(alert.getByRole('status').first()).toContainText('9002');
  await expect(reason).toBeEmpty();
  await expect(address).toBeEnabled();
  expect(await harness.evaluate((view) => view.pending())).toEqual([46]);
  await harness.evaluate((view) => view.close());
  await harness.dispose();
});

test('Overwatch settings control incoming alerts and reset handled pairs', async({page}) => {
  await useListedAccounts(page);
  await preparePopupSandbox(page, false, {a11y: true});
  const harness = await page.evaluateHandle(async() => {
    const [{default: Settings}, {startOverwatch}, {emptyOverwatch, nextOverwatchState}, {default: rootScope},
      {getMockManagers, useMockManagers}, {renderComponent}, {getMiddleware}] = await Promise.all([
      window.e2eImport('/src/components/scamGram/overwatchSettings.tsx'),
      window.e2eImport('/src/lib/scamGram/overwatch.ts'),
      window.e2eImport('/src/lib/scamGram/overwatchState.ts'),
      window.e2eImport('/src/lib/rootScope.ts'),
      window.e2eImport('/src/components/popupSandbox/environment.ts'),
      window.e2eImport('/src/helpers/solid/renderComponent.tsx'),
      window.e2eImport('/src/helpers/middleware.ts')
    ]);
    let state = emptyOverwatch;
    getMockManagers().override({scamGramOverwatch: {
      update: (action: OverwatchAction) => state = nextOverwatchState(state, action)
    }});
    const restore = useMockManagers();
    const stop = startOverwatch();
    const container = document.getElementById('page-chats')!;
    container.style.display = 'block';
    const settings = container.appendChild(document.createElement('div'));
    Object.assign(settings.style, {position: 'fixed', insetInline: '0', bottom: '0', zIndex: '2'});
    const middleware = getMiddleware();
    renderComponent({element: settings, Component: Settings, middleware: middleware.get(),
      props: {title: 'ScamGram.Overwatch', resetTitle: 'ScamGram.Overwatch.Reset'}});
    let mid = 44;
    return {
      deliver(userId: number) {
        rootScope.dispatchEventSingle('history_multiappend', {
          _: 'message', peer_id: {_: 'peerChat', chat_id: 31}, peerId: -31, fromId: userId, mid: ++mid,
          date: Math.floor(Date.now() / 1000), pFlags: {}
        });
      },
      pendingIds: () => state.pending.map((alert: {userId: number}) => alert.userId),
      enabled: () => !!state.since,
      close() { middleware.destroy(); stop(); restore(); }
    };
  });

  const toggle = page.locator('label').filter({has: page.getByText('Overwatch mode', {exact: true})});
  const dismiss = page.getByRole('button', {name: 'Dismiss', exact: true});
  const sendUpdate = (id: number) => harness.evaluate((view, userId) => view.deliver(userId), id);
  const pending = () => harness.evaluate((view) => view.pendingIds());
  const enabled = () => harness.evaluate((view) => view.enabled());
  await toggle.click();
  await expect.poll(enabled).toBe(true);
  await sendUpdate(9001);
  await expect.poll(pending).toEqual([9001]);
  await dismiss.click();
  await expect.poll(pending).toEqual([]);
  await sendUpdate(9001);
  await sendUpdate(9002);
  await expect.poll(pending).toEqual([9002]);
  await page.getByRole('button', {name: 'Reset handled alerts'}).click();
  const resetNotice = page.getByText('Future activity can alert you about previously handled accounts again.');
  await expect(resetNotice).toBeVisible();
  await sendUpdate(9001);
  await expect.poll(pending).toEqual([9002, 9001]);
  // Telegram's toast consumes the next mouse click while it is visible.
  await expect(resetNotice).toBeHidden();
  await toggle.click();
  await expect.poll(enabled).toBe(false);
  await expect(dismiss).toHaveCount(0);
  await toggle.click();
  await expect.poll(enabled).toBe(true);
  await expect(dismiss).toBeVisible();
  await dismiss.click();
  await expect.poll(pending).toEqual([9001]);
  await harness.evaluate((view) => view.close());
  await harness.dispose();
});

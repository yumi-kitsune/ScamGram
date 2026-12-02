import {expect, type Page} from '@playwright/test';
import type {ChannelsChannelParticipants, User} from '@layer';
import {test} from './workerContext';
import {preparePopupSandbox} from './popupSandbox.helpers';

const listed = 1252;

async function openMembers(page: Page, {denyCopy = false, holdScan = false} = {}) {
  await page.addInitScript((id) => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => input === 'https://countersign.chat/api/scammer_ids_v2.json' ?
      Promise.resolve(Response.json({generated_at: 1, count: 1, data: {[id]: {topic_id: 99}}})) : fetch(input, init);
  }, listed);
  await preparePopupSandbox(page);
  return page.evaluateHandle(async({listed, denyCopy, holdScan}) => {
    const [{default: Search}, {getMiddleware}, {seedMirror}, {getMockManagers}, {MEGAGROUP_ID, peers}] = await Promise.all([
      window.e2eImport('/src/components/appSearchSuper.ts'), window.e2eImport('/src/helpers/middleware.ts'),
      window.e2eImport('/src/components/popupSandbox/bootstrapState.ts'), window.e2eImport('/src/components/popupSandbox/environment.ts'),
      window.e2eImport('/src/components/popupSandbox/fixtures.ts')
    ]);
    const users = Array.from({length: 252}, (_, i) => {
      const id = 1001 + i;
      const user: User.user = {_: 'user', id, first_name: 'Member ' + id, pFlags: {}};
      peers[id] = user;
      seedMirror('peers', String(id), user);
      return user;
    });
    const participants = ({offset = 0, limit}: {offset?: number, limit: number}): ChannelsChannelParticipants.channelsChannelParticipants => {
      const slice = users.slice(offset, offset + limit);
      return {
        _: 'channels.channelParticipants', count: users.length, users: slice, chats: [],
        participants: slice.map(({id}) => ({_: 'channelParticipant', user_id: id, date: 1}))
      };
    };
    const offsets: number[] = [];
    const written: string[] = [];
    let clipboardItems = 0;
    let settledItems = 0;
    const capture = (text: string) => {
      if(denyCopy) throw new DOMException('Copy blocked', 'NotAllowedError');
      written.push(text);
    };
    // Keep every path, including the legacy fallback, inside this page's synthetic clipboard.
    Object.defineProperty(navigator, 'clipboard', {value: {
      write: async([item]: ClipboardItem[]) => {
        ++clipboardItems;
        try {
          capture(await (await item.getType('text/plain')).text());
        } finally {
          ++settledItems;
        }
      },
      writeText: async(text: string) => capture(text)
    }});
    document.execCommand = () => false;
    let releaseScan: () => void;
    const gate = holdScan && new Promise<void>((resolve) => { releaseScan = resolve; });
    const mocks = getMockManagers();
    mocks.override({
      appChatsManager: {isChannel: () => true},
      appUsersManager: {getUserStatusForSort: (id: number) => listed - id},
      appProfileManager: {
        getParticipants: async(request: {offset?: number, limit: number}) => {
          if(gate) await gate;
          return participants(request);
        },
        getChannelParticipants: (request: {offset?: number, limit: number}) => {
          offsets.push(request.offset ?? 0);
          return participants(request);
        }
      }
    });
    const contentTab = document.body.appendChild(document.createElement('section'));
    contentTab.id = 'members-fixture';
    Object.assign(contentTab.style, {position: 'fixed', inset: '0', overflow: 'auto', zIndex: '2147483647'});
    const mediaTab = {type: 'members', contentTab, itemsTab: contentTab.appendChild(document.createElement('div'))};
    const context = {managers: mocks.managers, searchContext: {peerId: -MEGAGROUP_ID}, middleware: getMiddleware(),
      nextRates: {}, loaded: {}, setCounter() {}, afterPerforming() {}};
    const next = () => Search.prototype.loadMembers.call(context, {mediaTab});
    await next();
    return {
      next: async() => { await next(); return offsets; },
      release: () => releaseScan(),
      get clipboardItems() { return clipboardItems; },
      get settledItems() { return settledItems; },
      written
    };
  }, {listed, denyCopy, holdScan});
}

test('Scan mode copies a report from the starting gesture and preserves the native Members cursor', async({page}) => {
  const fixture = await openMembers(page, {holdScan: true});

  const panel = page.locator('#members-fixture');
  const rows = panel.locator('.chatlist > [data-peer-id]');
  const button = panel.getByRole('button', {name: 'Scan mode'});
  await expect(rows).toHaveCount(50);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.press('Enter');
  // Safari needs the write to begin during the gesture, before even the first participant page arrives.
  if(await page.evaluate(() => typeof ClipboardItem !== 'undefined')) {
    expect(await fixture.evaluate((state) => state.clipboardItems)).toBe(1);
  }
  await fixture.evaluate((state) => state.release());
  await expect(rows).toHaveCount(51);
  await expect(rows.first()).toHaveAttribute('data-peer-id', String(listed));
  await expect.poll(() => fixture.evaluate((state) => state.written.length)).toBe(1);
  const report = await fixture.evaluate((state) => state.written[0]);
  expect(report).toContain('Member 1252');
  expect(report).toContain('https://t.me/scamtrackinglist/99');
  expect(report).not.toContain('Member 1001');
  await panel.getByRole('button', {name: 'Copy report'}).press('Enter');
  await expect.poll(() => fixture.evaluate((state) => state.written)).toEqual([report, report]);

  expect(await fixture.evaluate((state) => state.next())).toEqual([0, 50]);
  await expect(rows).toHaveCount(251);
  expect(await fixture.evaluate((state) => state.next())).toEqual([0, 50, 250]);
  await expect(rows).toHaveCount(252);
  await expect(panel.locator('.chatlist > [data-peer-id="1251"]')).toHaveCount(1);
  await button.press('Space');
  await expect(rows.first()).toHaveAttribute('data-peer-id', '1001');
  await expect(rows.last()).toHaveAttribute('data-peer-id', String(listed));
  await expect(panel.getByRole('button', {name: 'Copy report'})).toHaveCount(0);
});

test('when clipboard writes are denied the complete report remains selectable', async({page}) => {
  await page.setViewportSize({width: 320, height: 680});
  const fixture = await openMembers(page, {denyCopy: true});
  await page.evaluate(() => window.popupSandbox.setDirection('rtl'));
  const panel = page.locator('#members-fixture');
  const button = panel.getByRole('button', {name: 'Scan mode'});
  const activate = await page.evaluate(() => !!navigator.maxTouchPoints) ? 'tap' : 'click';
  await button[activate]();
  const field = panel.getByRole('textbox', {name: 'Scan report'});
  await expect(field).toBeVisible();
  await expect(field).toHaveAttribute('readonly', '');
  await expect(field).toHaveValue(/https:\/\/t\.me\/scamtrackinglist\/99/);
  expect(await field.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth + 1;
  })).toBe(true);
  const report = await field.inputValue();
  await panel.getByRole('button', {name: 'Copy report'})[activate]();
  await expect.poll(() => field.evaluate((node: HTMLTextAreaElement) =>
    node.value.slice(node.selectionStart, node.selectionEnd))).toBe(report);
  expect(await fixture.evaluate((state) => state.written)).toEqual([]);
  await button[activate]();
  await expect(field).toHaveCount(0);
});

test('switching off an unfinished scan discards its pending clipboard write', async({page}) => {
  const fixture = await openMembers(page, {holdScan: true});
  const panel = page.locator('#members-fixture');
  const button = panel.getByRole('button', {name: 'Scan mode'});
  await button.press('Enter');
  await button.press('Enter');
  if(await fixture.evaluate((state) => state.clipboardItems)) {
    await expect.poll(() => fixture.evaluate((state) => state.settledItems)).toBe(1);
  }
  await fixture.evaluate((state) => state.release());
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.getByRole('button', {name: 'Copy report'})).toHaveCount(0);
  await button.press('Enter');
  await expect(panel.getByRole('status').filter({hasText: 'Report copied'})).toBeVisible();
  expect(await fixture.evaluate((state) => state.written.length)).toBe(1);
});

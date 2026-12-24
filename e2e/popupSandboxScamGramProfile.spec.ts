import {expect, type Page} from '@playwright/test';
import {test} from './workerContext';
import {openStory, preparePopupSandbox} from './popupSandbox.helpers';

const user = {kind: 'user', id: 777002, name: 'Alice Anderson', target: {_: 'messageEntityMentionName', user_id: 777002}};
const channel = {kind: 'channel', id: 888002, name: 'Sandbox Channel', target: {_: 'messageEntityTextUrl', url: 'https://t.me/sandbox_channel'}};

async function openProfile(page: Page, {kind, id}: {kind: string, id: number}, hasTouch: boolean) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/, (route) => route.abort());
  await preparePopupSandbox(page, false, {a11y: !hasTouch});
  const copies = await page.evaluateHandle(async() => {
    const {getCopiedTextWithEntities} = await window.e2eImport('/src/helpers/prepareTextWithEntitiesForCopying.ts');
    const writes: {plain: string, text?: string, entities?: unknown[]}[] = [];
    Object.defineProperty(navigator, 'clipboard', {value: {
      writeText: async(plain: string) => { writes.push({plain}); },
      write: async([item]: ClipboardItem[]) => {
        const plain = await (await item.getType('text/plain')).text();
        const html = await (await item.getType('text/html')).text();
        const {text, entities} = getCopiedTextWithEntities(new DOMParser().parseFromString(html, 'text/html'));
        writes.push({plain, text, entities});
      }
    }});
    document.execCommand = () => false;
    return writes;
  });
  if(kind === 'channel') await page.evaluate(() => window.popupSandbox.setDirection('rtl'));
  if(kind === 'user') await page.evaluate(async() => {
    const {contactUser, photo} = await window.e2eImport('/src/components/popupSandbox/fixtures.ts');
    const {getMockManagers} = await window.e2eImport('/src/components/popupSandbox/environment.ts');
    getMockManagers().override({appAvatarsManager: {loadAvatar: () => '/assets/img/camomile.jpg'}});
    contactUser.photo = {_: 'userProfilePhoto', pFlags: {}, photo_id: photo.id, dc_id: photo.dc_id};
  });
  expect(await openStory(page, 'peerProfile/' + kind)).toBeNull();
  const row = page.locator('.popup').getByRole('button').filter({hasText: String(id)});
  await expect(row.getByText(String(id), {exact: true})).toHaveAttribute('dir', 'ltr');
  if(kind === 'user') await expect(row).toContainText('DC 2');
  else await expect(row).not.toContainText('DC');
  return {row, copies};
}

for(const {kind, id, name, target} of [user, channel]) test(`copy a ${kind} ID with the profile name`, async({page, hasTouch}) => {
  const {row, copies} = await openProfile(page, {kind, id}, hasTouch);
  if(hasTouch) await row.tap();
  else {
    await row.click();
    await row.press('Enter');
  }

  const prefix = id + ' --- ';
  const expected = {plain: prefix + name, text: prefix + name, entities: [{...target, offset: prefix.length, length: name.length}]};
  await expect.poll(() => copies.jsonValue()).toEqual(hasTouch ? [expected] : [expected, expected]);
});

test('Copy ID from the profile context menu copies only the number', async({page, hasTouch}) => {
  test.skip(hasTouch, 'Right-click requires a mouse');
  const {row, copies} = await openProfile(page, user, hasTouch);
  await row.click({button: 'right'});
  await page.getByRole('menuitem', {name: 'Copy ID'}).click({timeout: 5000});
  await expect.poll(() => copies.jsonValue()).toEqual([{plain: String(user.id)}]);
});

import {expect} from '@playwright/test';
import {test} from './workerContext';
import {preparePopupSandbox} from './popupSandbox.helpers';

test('address a synthetic join event and edit its linked reply without sending', async({page}) => {
  await preparePopupSandbox(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const state = await page.evaluateHandle(async() => {
    const [{default: ChatInput}, {default: Chat}, {hotReloadGuard}, {getMockManagers}, fixtures, {addressOverwatchAlert}] = await Promise.all([
      window.e2eImport('/src/components/chat/input.ts'), window.e2eImport('/src/components/chat/chat.ts'),
      window.e2eImport('/src/lib/solidjs/hotReloadGuardProvider.tsx'), window.e2eImport('/src/components/popupSandbox/environment.ts'),
      window.e2eImport('/src/components/popupSandbox/fixtures.ts'), window.e2eImport('/src/components/scamGram/overwatchReply.ts')
    ]);
    const mocks = getMockManagers();
    const target = {peerId: fixtures.MEGAGROUP_PEER_ID, threadId: 5, mid: 64, topicId: 732};
    const message = {_: 'messageService', pFlags: {}, fromId: fixtures.CONTACT_USER_ID, from_id: {_: 'peerUser', user_id: fixtures.CONTACT_USER_ID},
      peerId: target.peerId, peer_id: {_: 'peerChannel', channel_id: fixtures.MEGAGROUP_ID}, id: 64, mid: target.mid, date: 1,
      action: {_: 'messageActionChatAddUser', users: [fixtures.CONTACT_USER_ID]}};
    let sends = 0;
    mocks.override({
      appMessagesManager: {reloadMessage: () => message, sendText: () => ++sends},
      appDraftsManager: {getDraft: (): undefined => undefined},
      appEmojiManager: {prepareAndSearchEmojis: (): never[] => []}
    });
    const im = Object.create(hotReloadGuard.appImManager);
    const chat = new Chat(im, mocks.managers, true, {sharedMedia: true});
    Object.defineProperty(im, 'chat', {value: chat});
    hotReloadGuard.appImManager = im;
    im.setInnerPeer = async() => {};
    chat.peerId = target.peerId;
    chat.threadId = target.threadId;
    chat.historyStorage = {};
    chat.bubbles = {canForward: () => false, followChatPadding: () => 0, getMiddleware: chat.middlewareHelper.get.bind(chat.middlewareHelper),
      scrollable: {isScrolledToEnd: false, loadedAll: {bottom: false}}};
    chat.canSend = () => true;
    const input = chat.input = new ChatInput(chat, im, mocks.managers, 'chat-input');
    input.construct();
    input.constructPeerHelpers();
    chat.container.append(input.chatInput);
    Object.assign(chat.container.style, {position: 'fixed', inset: '0', display: 'block', zIndex: '2147483647'});
    document.body.append(chat.container);
    input.chatInput.classList.remove('hide');
    input.setMessageInputEditable(true);
    await input.richMessageInput.richReady;
    const result = await addressOverwatchAlert(target, () => true);
    return {result, get draft() {return input.getCurrentInputAsDraft();}, get sends() {return sends;}};
  });
  expect(await state.evaluate((s) => s.result)).toBe('ready');
  const field = page.locator('.chat .input-message-input');
  await expect(field.getByRole('link', {name: 'listed scammer'})).toHaveAttribute('href', 'https://t.me/scamtrackinglist/732');
  await expect(field).toHaveText('Hey, this is a listed scammer');
  const reply = page.locator('.chat .reply').last();
  await expect(reply).toBeVisible();
  await expect(reply).toContainText(/join|added/i);
  await field.press('Home');
  await page.keyboard.insertText('Admin — ');
  await expect(field).toHaveText('Admin — Hey, this is a listed scammer');
  const draft = await state.evaluate((s) => s.draft);
  expect(draft.reply_to.reply_to_msg_id).toBe(64);
  expect(draft.pFlags.no_webpage).toBe(true);
  expect(draft.entities).toContainEqual({_: 'messageEntityTextUrl', offset: 23, length: 14, url: 'https://t.me/scamtrackinglist/732'});
  expect(await state.evaluate((s) => s.sends)).toBe(0);
  expect(errors).toEqual([]);
});

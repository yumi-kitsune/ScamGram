import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {Message} from '@layer';
import type {AppManagers} from '@lib/managers';
import {getMiddleware} from '@helpers/middleware';
import '@helpers/peerIdPolyfill';
import {getScamForwardSuggestion} from '@lib/scamGram/forwardSuggestion';
import {getScamTopicId} from '@lib/scamGram/index';

vi.mock('@lib/scamGram/index', () => ({
  getScamTopicId: vi.fn(),
  loadScamIndex: vi.fn(),
  SCAM_TRACKING_USERNAME: 'scamtrackinglist'
}));

const myId = 10, sender = 20, chatId = 50, topicId = 7, threadId = 1007;
const message = (fromId: PeerId, more: Partial<Message.message> = {}) => ({
  _: 'message', fromId, peerId: -80, pFlags: {}, ...more
} as Message.message);

describe('the listing topic in the forward picker', () => {
  const resolveUsername = vi.fn();
  const generateMessageId = vi.fn();
  const getForumTopicOrReload = vi.fn();
  const canSendToPeer = vi.fn();
  const managers = {
    appUsersManager: {resolveUsername},
    appMessagesIdsManager: {generateMessageId},
    dialogsStorage: {getForumTopicOrReload},
    appMessagesManager: {canSendToPeer}
  } as unknown as AppManagers;
  const suggest = (messages: (Message.message | undefined)[]) => getScamForwardSuggestion(messages, myId, managers, ['send_plain', 'send_photos']);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getScamTopicId).mockImplementation((id) => id === sender ? topicId : undefined);
    resolveUsername.mockResolvedValue({_: 'channel', id: chatId, pFlags: {forum: true}});
    generateMessageId.mockResolvedValue(threadId);
    getForumTopicOrReload.mockResolvedValue({id: threadId});
    canSendToPeer.mockResolvedValue(true);
  });

  it('uses the topic of the same sender across source chats, with rights for every kind of selected message', async() => {
    const load = suggest([message(sender), message(sender, {peerId: sender})]);
    expect(await load?.(getMiddleware().get())).toEqual({peerId: -chatId, threadId, subtitle: '@scamtrackinglist'});
    expect(resolveUsername).toHaveBeenCalledWith('scamtrackinglist');
    expect(generateMessageId).toHaveBeenCalledWith(topicId, chatId);
    expect(getForumTopicOrReload).toHaveBeenCalledWith(-chatId, threadId);
    expect(canSendToPeer.mock.calls).toEqual([[-chatId, threadId, 'send_plain'], [-chatId, threadId, 'send_photos']]);
  });

  it('skips a mixed or unknown selection, a channel author, and an outgoing DM attributed to its recipient', () => {
    for(const messages of [[], [message(sender), message(22)], [message(sender), undefined], [message(-chatId)],
      [message(sender, {peerId: sender, pFlags: {out: true}})]]) {
      expect(suggest(messages)).toBeUndefined();
    }
  });

  it('omits the row for unlisted senders, closed pickers, unavailable topics and restricted forwards', async() => {
    const middleware = getMiddleware();
    expect(await suggest([message(22)])!(middleware.get())).toBeUndefined();
    const closed = middleware.get();
    middleware.destroy();
    expect(await suggest([message(sender)])!(closed)).toBeUndefined();
    expect(resolveUsername).not.toHaveBeenCalled();

    getForumTopicOrReload.mockResolvedValueOnce(undefined);
    expect(await suggest([message(sender)])!(getMiddleware().get())).toBeUndefined();
    expect(canSendToPeer).not.toHaveBeenCalled();
    canSendToPeer.mockResolvedValueOnce(false);
    expect(await suggest([message(sender)])!(getMiddleware().get())).toBeUndefined();
  });
});

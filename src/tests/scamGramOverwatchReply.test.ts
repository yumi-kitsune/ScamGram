import {beforeEach, describe, expect, it, vi} from 'vitest';
import {getMiddleware} from '@helpers/middleware';
import {addressOverwatchAlert} from '@components/scamGram/overwatchReply';

const {im, session} = vi.hoisted(() => ({
  im: {setInnerPeer: vi.fn(), chat: {} as ReturnType<typeof chatFixture>},
  session: {leaving: false}
}));
vi.mock('@lib/solidjs/hotReloadGuardProvider', () => ({hotReloadGuard: {appImManager: im}}));
vi.mock('@lib/accounts/getCurrentAccount', () => ({getAccountSession: () => session, isSessionLeaving: () => session.leaving}));

const target = {peerId: -31, threadId: 27, mid: 52, topicId: 643};
const open = () => addressOverwatchAlert(target, () => true);
function chatFixture() {
  const message = {_: 'message', mid: target.mid, peerId: target.peerId, deleted: false};
  const input = {
    messageInput: document.createElement('div'), canSendPlain: vi.fn(() => true),
    getCurrentInputAsDraft: vi.fn(), isInputEmpty: vi.fn(() => true), replyToMsgId: 0,
    getChatInputReplyToFromMessage: ({mid}: typeof message) => ({replyToMsgId: mid}),
    initMessageReply: vi.fn(({replyToMsgId}: {replyToMsgId: number}, _automatic: boolean, _message: typeof message) => {
      input.replyToMsgId = replyToMsgId;
    }),
    setInputValue: vi.fn(() => true), suppressWebPagePreview: vi.fn()
  };
  return {
    ...target, input, middlewareHelper: getMiddleware(), setMessageId: vi.fn(), message,
    managers: {
      appMessagesManager: {reloadMessage: vi.fn(async(): Promise<typeof message | undefined> => message), isMessageKnownUnavailable: vi.fn()},
      appDraftsManager: {getDraft: vi.fn()}
    }
  };
}

describe('addressing an Overwatch alert', () => {
  beforeEach(() => {
    im.setInnerPeer.mockReset();
    im.chat = chatFixture();
    session.leaving = false;
  });

  it.each(['message', 'messageService'])('opens the exact %s, replies to it and fills the linked text', async(kind) => {
    const {input, message, managers} = im.chat;
    message._ = kind;
    expect(await open()).toBe('ready');
    expect(im.setInnerPeer).toHaveBeenCalledWith({peerId: target.peerId, threadId: target.threadId, lastMsgId: target.mid});
    expect(managers.appMessagesManager.reloadMessage).toHaveBeenCalledWith(target.peerId, target.mid);
    expect(input.initMessageReply).toHaveBeenCalledWith({replyToMsgId: target.mid}, false, message);
    const url = 'https://t.me/scamtrackinglist/643';
    expect(input.setInputValue).toHaveBeenCalledWith({text: 'Hey, this is a known scammer',
      entities: [{_: 'messageEntityTextUrl', url, offset: 15, length: 13}]});
    expect(input.suppressWebPagePreview).toHaveBeenCalledWith(url);
  });

  it('still jumps when the first navigation only raises the chat column on mobile', async() => {
    im.setInnerPeer.mockResolvedValue(false);
    expect(await open()).toBe('ready');
    expect(im.chat.setMessageId).toHaveBeenCalledWith({lastMsgId: target.mid});
  });

  it.each(['field', 'restoring', 'editing', 'dictating'])('leaves the composer untouched while busy (%s)', async(where) => {
    const {input, managers} = im.chat;
    if(where === 'field') input.getCurrentInputAsDraft.mockReturnValue({message: 'Keep me'});
    if(where === 'restoring') managers.appDraftsManager.getDraft.mockResolvedValue({rich_message: {}});
    if(where === 'editing') Object.assign(input, {helperType: 'edit'});
    if(where === 'dictating') Object.assign(input, {recordingOrDictating: true});
    expect(await open()).toBe('draft');
    expect(input.initMessageReply).not.toHaveBeenCalled();
    expect(input.setInputValue).not.toHaveBeenCalled();
  });

  it.each(['deleted', 'missing', 'network'])('leaves the composer alone when a target cannot be loaded (%s)', async(reason) => {
    const {input, managers, message} = im.chat;
    if(reason === 'deleted') message.deleted = true;
    else managers.appMessagesManager.reloadMessage.mockResolvedValue(undefined);
    managers.appMessagesManager.isMessageKnownUnavailable.mockResolvedValue(reason === 'missing');
    expect(await open()).toBe(reason === 'network' ? 'unavailable' : 'missing');
    expect(input.initMessageReply).not.toHaveBeenCalled();
    expect(input.setInputValue).not.toHaveBeenCalled();
  });

  it.each(['account', 'chat', 'read-only'])('stops when the target becomes unavailable (%s)', async(reason) => {
    const chat = im.chat;
    chat.managers.appMessagesManager.reloadMessage.mockImplementation(async() => {
      if(reason === 'account') session.leaving = true;
      if(reason === 'chat') im.chat = chatFixture();
      if(reason === 'read-only') chat.input.canSendPlain.mockReturnValue(false);
      return chat.message;
    });
    expect(await open()).toBe('unavailable');
    expect(chat.input.initMessageReply).not.toHaveBeenCalled();
    expect(chat.input.setInputValue).not.toHaveBeenCalled();
  });
});

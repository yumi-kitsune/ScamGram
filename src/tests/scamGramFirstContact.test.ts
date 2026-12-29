import {beforeEach, describe, expect, it, vi} from 'vitest';
import {watchScamContacts} from '@lib/scamGram/firstContact';
import {isListedScammer, isScamIndexLive} from '@lib/scamGram/index';
import type {Message} from '@layer';

vi.mock('@config/modes', () => ({default: {test: false}}));
vi.mock('@lib/scamGram/index', () => ({
  loadScamIndex: vi.fn(),
  isScamIndexLive: vi.fn(),
  isListedScammer: vi.fn()
}));

const incoming = (changes: Partial<Message.message> = {}): Message.message => ({
  _: 'message', id: 10, mid: 10, date: 101, peerId: 42, fromId: 42,
  peer_id: {_: 'peerUser', user_id: 42}, pFlags: {}, message: 'hello', ...changes
});

function fixture() {
  const state = {scamGramAutoReportSince: 100, scamGramFirstContacts: {}};
  const managers = {
    apiUpdatesManager: {addEventListener: vi.fn()},
    appPeersManager: {peerId: 1},
    appStateManager: {
      getState: async() => state,
      storage: {get: async(key: keyof typeof state) => structuredClone(state[key])},
      pushToState: async(key: string, value: object) => Object.assign(state, {[key]: value})
    },
    appProfileManager: {getPeerSettings: vi.fn().mockResolvedValue({pFlags: {report_spam: true}})},
    appMessagesManager: {
      requestHistory: vi.fn().mockResolvedValue({messages: [incoming()]}),
      reportSpam: vi.fn().mockResolvedValue(true), log: {warn: vi.fn()}
    },
    appUsersManager: {toggleBlock: vi.fn().mockResolvedValue(undefined)}
  };
  const attach = () => {
    const resumed = watchScamContacts(managers as unknown as Parameters<typeof watchScamContacts>[0]);
    const [name, handler] = managers.apiUpdatesManager.addEventListener.mock.lastCall!;
    expect(name).toBe('updateNewMessage');
    return Object.assign((message: Message = incoming()) => handler({message}), {resumed});
  };
  return {...managers, state, attach, receive: attach()};
}

describe('ScamGram first private contact', () => {
  beforeEach(() => {
    vi.mocked(isListedScammer).mockImplementation((id) => id === 42);
    vi.mocked(isScamIndexLive).mockReturnValue(true);
  });

  it('reports and blocks once across duplicate updates and worker restarts, preserving history', async() => {
    const {receive, attach, appMessagesManager, appUsersManager} = fixture();
    await Promise.all([receive(), receive()]);
    await attach()();
    expect(appMessagesManager.reportSpam.mock.calls).toEqual([[42]]);
    expect(appUsersManager.toggleBlock.mock.calls).toEqual([[42, true]]);
    expect(appMessagesManager.reportSpam.mock.invocationCallOrder[0]).toBeLessThan(appUsersManager.toggleBlock.mock.invocationCallOrder[0]);
    expect(appMessagesManager.requestHistory.mock.calls).toEqual([[{peerId: 42, offsetId: 10, addOffset: -1, limit: 2}]]);
  });

  it('skips group, outgoing, self, service, old and unlisted messages, stale listings, and accounts without consent', async() => {
    const {receive, state, appMessagesManager, appUsersManager} = fixture();
    await receive(incoming({peer_id: {_: 'peerChat', chat_id: 42}}));
    await receive(incoming({pFlags: {out: true}}));
    await receive(incoming({peerId: 1, fromId: 1}));
    await receive({...incoming(), _: 'messageService', action: {_: 'messageActionEmpty'}});
    await receive(incoming({peerId: 17, fromId: 17}));
    await receive(incoming({date: 99}));
    vi.mocked(isScamIndexLive).mockReturnValue(false);
    await receive();
    vi.mocked(isScamIndexLive).mockReturnValue(true);
    state.scamGramAutoReportSince = 0;
    await receive();
    expect(appMessagesManager.requestHistory).not.toHaveBeenCalled();
    expect(appMessagesManager.reportSpam).not.toHaveBeenCalled();
    expect(appUsersManager.toggleBlock).not.toHaveBeenCalled();
  });

  it('skips an established conversation, a deleted trigger, and consent withdrawn during the lookup', async() => {
    const {receive, state, appMessagesManager, appUsersManager} = fixture();
    appMessagesManager.requestHistory.mockResolvedValueOnce({messages: [incoming(), incoming({id: 9})]});
    await receive();
    appMessagesManager.requestHistory.mockResolvedValueOnce({messages: []});
    await receive();
    appMessagesManager.requestHistory.mockImplementationOnce(async() => {
      state.scamGramAutoReportSince = 0;
      return {messages: [incoming()]};
    });
    await receive();
    expect(appMessagesManager.reportSpam).not.toHaveBeenCalled();
    expect(appUsersManager.toggleBlock).not.toHaveBeenCalled();
  });

  it('retries just the incomplete action', async() => {
    const {receive, attach, appMessagesManager, appUsersManager} = fixture();
    appUsersManager.toggleBlock.mockRejectedValueOnce(new Error('offline'));
    await receive();
    await attach().resumed;
    expect(appMessagesManager.reportSpam).toHaveBeenCalledTimes(1);
    expect(appUsersManager.toggleBlock.mock.calls).toEqual([[42, true], [42, true]]);
  });

  it('retries a failed report while the sender is blocked, without another message', async() => {
    vi.useFakeTimers();
    try {
      const {receive, appMessagesManager, appUsersManager} = fixture();
      appMessagesManager.reportSpam.mockRejectedValueOnce(new Error('offline'));
      await receive();
      expect(appUsersManager.toggleBlock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(appMessagesManager.reportSpam).toHaveBeenCalledTimes(2);
      expect(appUsersManager.toggleBlock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('blocks when Telegram does not offer spam reporting', async() => {
    const {receive, appProfileManager, appMessagesManager, appUsersManager} = fixture();
    appProfileManager.getPeerSettings.mockResolvedValue({pFlags: {}});
    await receive();
    expect(appMessagesManager.reportSpam).not.toHaveBeenCalled();
    expect(appUsersManager.toggleBlock).toHaveBeenCalledWith(42, true);
  });
});

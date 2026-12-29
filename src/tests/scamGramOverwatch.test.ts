// @vitest-environment ./src/tests/domEnv.ts
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {endAccountSession, getAccountSession, setCurrentAccount} from '@lib/accounts/getCurrentAccount';
import {getOverwatchSettings, resetOverwatchSeen, setOverwatchEnabled, startOverwatch} from '@lib/scamGram/overwatch';
import type {OverwatchEvent} from '@lib/scamGram/overwatchEvents';
import {emptyOverwatch, nextOverwatchState, type OverwatchAction, type OverwatchState} from '@lib/scamGram/overwatchState';
import type {mountOverwatchAlert} from '@components/scamGram/overwatchAlert';
import type {addressOverwatchAlert} from '@components/scamGram/overwatchReply';

const panel = {show: vi.fn<ReturnType<typeof mountOverwatchAlert>['show']>(), destroy: vi.fn()};
const compose = vi.hoisted(() => vi.fn<typeof addressOverwatchAlert>());
const root = vi.hoisted(() => new EventTarget());
const events = new Set<(event: OverwatchEvent) => void>();
const accounts = new Map<number, OverwatchState>();
const topics = new Map<number, number>();

vi.mock('@lib/rootScope', () => ({default: root}));
vi.mock('@lib/accounts/bindManagersToAccount', () => ({
  bindManagersToSession() {
    const account = getAccountSession().accountNumber;
    return {scamGramOverwatch: {update: async(action: OverwatchAction) => {
      const state = nextOverwatchState(accounts.get(account) ?? emptyOverwatch, action);
      accounts.set(account, state);
      return state;
    }}};
  }
}));
vi.mock('@lib/scamGram/overwatchEvents', () => ({
  subscribeOverwatchEvents(callback: (event: OverwatchEvent) => void) {
    events.add(callback);
    return () => events.delete(callback);
  }
}));
vi.mock('@lib/scamGram/index', () => ({
  isScamIndexLive: () => true, loadScamIndex: () => Promise.resolve(), getScamTopicId: (id: number) => topics.get(id)
}));
vi.mock('@components/scamGram/overwatchAlert', () => ({mountOverwatchAlert: () => panel}));
vi.mock('@components/scamGram/overwatchReply', () => ({addressOverwatchAlert: compose}));

const sendEvent = (mid: number, peerId = -10, userId = 22, kind: OverwatchEvent['kind'] = 'message') =>
  events.forEach((listener) => listener({date: Math.floor(Date.now() / 1000), mid, peerId, userId, kind}));
const view = () => panel.show.mock.lastCall!;
const pending = (account = 1) => accounts.get(account)?.pending.map(({mid}) => mid);
let stop: () => void;

describe('Overwatch alert lifecycle', () => {
  beforeEach(async() => {
    vi.stubGlobal('BroadcastChannel', undefined);
    accounts.clear();
    topics.set(22, 100);
    vi.clearAllMocks();
    compose.mockReset().mockResolvedValue('ready');
    setCurrentAccount(1);
    stop = startOverwatch();
    await vi.waitFor(() => expect(getOverwatchSettings()).toEqual({enabled: false}));
    await setOverwatchEnabled(true);
  });
  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
  });

  it('queues listed pairs once and advances only after a dismissal or a successful reply draft', async() => {
    sendEvent(1, -10, 999);
    sendEvent(2, -10, 22, 'join');
    sendEvent(3);
    sendEvent(4, -20);
    await vi.waitFor(() => expect(view()?.slice(0, 2)).toEqual([expect.objectContaining({mid: 2, kind: 'join', topicId: 100}), 2]));
    expect(pending()).toEqual([2, 4]);
    view()[5](); // Dismiss the first alert.
    await vi.waitFor(() => expect(view()[0].mid).toBe(4));
    expect(compose).not.toHaveBeenCalled();
    topics.delete(22);
    view()[4]();
    await vi.waitFor(() => expect(view()[3]).toBe('unavailable'));
    expect(compose).not.toHaveBeenCalled();
    topics.set(22, 200);
    compose.mockResolvedValueOnce('draft');
    view()[4](); // Address with an existing draft, then retry.
    await vi.waitFor(() => expect(view()[3]).toBe('draft'));
    expect(pending()).toEqual([4]);
    view()[4]();
    await vi.waitFor(() => expect(pending()).toEqual([]));
    expect(compose).toHaveBeenCalledTimes(2);
    expect(compose.mock.lastCall?.[0]).toMatchObject({peerId: -20, mid: 4, topicId: 200});
    sendEvent(5);
    sendEvent(6, -20);
    expect(pending()).toEqual([]);

    await resetOverwatchSeen();
    sendEvent(7);
    await vi.waitFor(() => expect(view()[0].mid).toBe(7));
  });

  it('pauses incoming events, keeps the queue across a restart, and resumes at the same alert', async() => {
    sendEvent(8);
    await vi.waitFor(() => expect(view()?.[0].mid).toBe(8));
    await setOverwatchEnabled(false);
    expect(panel.destroy).toHaveBeenCalled();
    expect(events.size).toBe(0);
    sendEvent(9, -20);
    stop();
    stop = startOverwatch();
    await vi.waitFor(() => expect(getOverwatchSettings()).toEqual({enabled: false}));
    await setOverwatchEnabled(true);
    sendEvent(10, -20);
    expect(events.size).toBe(1);
    await vi.waitFor(() => expect(view()[1]).toBe(2));
    expect(pending()).toEqual([8, 10]);
  });

  it('hides alerts and stops listening while locked, then restores the pending alert on unlock', async() => {
    sendEvent(10);
    await vi.waitFor(() => expect(view()?.[0].mid).toBe(10));
    endAccountSession();
    root.dispatchEvent(new Event('account_switched'));
    expect(panel.destroy).toHaveBeenCalledOnce();
    expect(events.size).toBe(0);
    expect(getOverwatchSettings()).toBeUndefined();
    panel.show.mockClear();
    setCurrentAccount(1);
    root.dispatchEvent(new Event('account_switched'));
    await vi.waitFor(() => expect(view()?.[0].mid).toBe(10));
    expect(events.size).toBe(1);
  });

  it('discards an interrupted action on account switch, even when the composer later reports success', async() => {
    sendEvent(11);
    await vi.waitFor(() => expect(view()?.[0].mid).toBe(11));
    let completeDraft!: (result: 'ready') => void;
    compose.mockImplementationOnce(() => new Promise((resolve) => { completeDraft = resolve; }));
    const [, , , , address, dismiss] = view();
    address();
    await vi.waitFor(() => expect(compose).toHaveBeenCalledOnce());
    setCurrentAccount(2);
    root.dispatchEvent(new Event('account_switched'));
    completeDraft('ready');
    dismiss();
    await vi.waitFor(() => expect(getOverwatchSettings()).toEqual({enabled: false}));
    expect(compose.mock.calls[0][1]()).toBe(false);
    expect(pending(1)).toEqual([11]);
    expect(pending(2)).toEqual([]);
    expect(panel.destroy).toHaveBeenCalled();
    await setOverwatchEnabled(true);
    sendEvent(12);
    await vi.waitFor(() => expect(view()[0].mid).toBe(12));
    expect(pending(1)).toEqual([11]);
  });
});

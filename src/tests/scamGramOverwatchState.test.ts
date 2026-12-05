import {describe, expect, it, vi} from 'vitest';
import type AppStateManager from '@appManagers/appStateManager';
import {createOverwatchManager, emptyOverwatch, nextOverwatchState, type OverwatchAlert} from '@lib/scamGram/overwatchState';

const enabled = {...emptyOverwatch, since: 50_000};
const message: OverwatchAlert = {peerId: -8, userId: 7, mid: 12, kind: 'message', topicId: 32, date: 51};
const join: OverwatchAlert = {...message, peerId: -9, mid: 40, kind: 'join'};
const enqueue = (alert: OverwatchAlert) => ({type: 'enqueue', since: enabled.since, alert} as const);
const finish = (alert: OverwatchAlert) => ({type: 'finish', since: enabled.since, alert} as const);

describe('Overwatch account queue', () => {
  it('keeps the first trigger per chat and user, and finishes only the head', () => {
    const first = nextOverwatchState(enabled, enqueue(message));
    expect(nextOverwatchState(first, enqueue({...message, mid: 14, kind: 'join'}))).toBe(first);
    const two = nextOverwatchState(first, enqueue(join));
    expect(nextOverwatchState(two, finish(join))).toBe(two);
    const next = nextOverwatchState(two, finish(message));
    expect(next.pending).toEqual([join]);
    expect(nextOverwatchState(next, enqueue({...message, mid: 18}))).toBe(next);
    const reset = nextOverwatchState(next, {type: 'reset'});
    expect(nextOverwatchState(reset, enqueue(message)).pending).toEqual([join, message]);
  });

  it('pauses pending alerts and rejects late updates from before or during the pause', () => {
    expect(nextOverwatchState(enabled, enqueue({...message, date: 49}))).toBe(enabled);
    const pending = nextOverwatchState(enabled, enqueue(message));
    const paused = nextOverwatchState(pending, {type: 'enable', enabled: false});
    expect(nextOverwatchState(paused, finish(message))).toBe(paused);
    const resumed = nextOverwatchState(paused, {type: 'enable', enabled: true});
    expect(resumed.pending).toEqual([message]);
    expect(nextOverwatchState(resumed, enqueue(join))).toBe(resumed);
  });

  it('serializes overlapping workers against persisted account state', async() => {
    let stored = enabled;
    let queue = Promise.resolve();
    const request = vi.fn((_name, callback) => {
      const running = queue.then(callback);
      queue = running.then(() => {});
      return running;
    });
    const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
    Object.defineProperty(navigator, 'locks', {configurable: true, value: {request}});
    const manager = () => ({
      storage: {get: async() => stored},
      getState: async() => ({scamGramOverwatch: emptyOverwatch}),
      pushToState: async(_key: string, state: typeof stored) => { stored = state; }
    }) as unknown as AppStateManager;
    try {
      const firstWorker = createOverwatchManager(manager(), 1);
      const secondWorker = createOverwatchManager(manager(), 1);
      await Promise.all([firstWorker.update(enqueue(message)), secondWorker.update(enqueue(join))]);
      expect(stored.pending).toEqual([message, join]);
      await firstWorker.update(finish(message));
      expect((await secondWorker.update(enqueue(message))).pending).toEqual([join]);
      expect(request.mock.calls.every(([key]) => key === 'scamgram-overwatch-store-1')).toBe(true);
    } finally {
      if(previous) Object.defineProperty(navigator, 'locks', previous);
      else Reflect.deleteProperty(navigator, 'locks');
    }
  });
});

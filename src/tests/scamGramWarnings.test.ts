import {expect, it, vi} from 'vitest';
import {getMiddleware} from '@helpers/middleware';
import generateFakeIcon from '@components/generateFakeIcon';
import {bindScamBubble, watchScamTitle} from '@components/scamGram/warnings';
import type PeerTitle from '@components/peerTitle';

const {topics, listeners} = vi.hoisted(() => ({
  topics: new Map<number, number>(),
  listeners: new Set<() => void>()
}));
vi.mock('@lib/scamGram/index', () => ({
  SCAM_TRACKING_USERNAME: 'scamtrackinglist',
  getScamTopicId: (id: number) => topics.get(id),
  subscribeScamIndex: (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
}));
vi.mock('@lib/langPack', () => ({
  default: {format: (key: string) => key},
  _i18n: (el: HTMLElement, key: string) => { el.textContent = key; }
}));

it('preserves Telegram-only warning badges and gives listed users a topic link', () => {
  expect(generateFakeIcon({})).toBeUndefined();
  expect(generateFakeIcon({scam: true}).tagName).toBe('SPAN');
  expect(generateFakeIcon({fake: true}).textContent).toBe('FakeMessage');
  const badge = generateFakeIcon({fake: true}, 17);
  expect(badge.textContent).toBe('ScamMessage');
  expect(badge.getAttribute('href')).toBe('#@scamtrackinglist?thread=17');
  expect(badge.getAttribute('aria-label')).toBeTruthy();
});

it('updates an existing bubble and title when a listing appears, moves or is removed', () => {
  const bubble = document.createElement('div');
  const name = document.createElement('span');
  const owner = getMiddleware();
  const title = {options: {peerId: 50, withIcons: true}, update: vi.fn()} as unknown as PeerTitle;
  const initialListeners = listeners.size;
  bindScamBubble(bubble, 50, owner.get(), name, {fake: true});
  watchScamTitle(title, 50);
  expect(name.textContent).toBe('FakeMessage');
  expect(bubble.classList.contains('scamgram-warning')).toBe(false);

  for(const topic of [10, 25]) {
    topics.set(50, topic);
    listeners.forEach((fn) => fn());
    expect(name.children).toHaveLength(1);
    expect(name.firstElementChild.getAttribute('href')).toBe(`#@scamtrackinglist?thread=${topic}`);
    expect(bubble.classList.contains('scamgram-warning')).toBe(true);
    watchScamTitle(title, 50);
  }
  topics.clear();
  listeners.forEach((fn) => fn());
  expect(title.update).toHaveBeenCalledTimes(3);
  expect(name.textContent).toBe('FakeMessage');
  expect(name.querySelector('a')).toBeNull();
  expect(bubble.classList.contains('scamgram-warning')).toBe(false);
  owner.destroy();
  expect(listeners.size).toBe(initialListeners);
});

it('tints a Telegram-flagged message even when its sender name is hidden', () => {
  const bubble = document.createElement('div');
  const owner = getMiddleware();
  bindScamBubble(bubble, 75, owner.get(), undefined, {scam: true});
  expect(bubble.classList.contains('scamgram-warning')).toBe(true);
  expect(bubble.querySelector('a')).toBeNull();
  owner.destroy();
});

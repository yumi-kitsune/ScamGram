import generateFakeIcon from '@components/generateFakeIcon';
import type PeerTitle from '@components/peerTitle';
import type {Middleware} from '@helpers/middleware';
import {hotEffect} from '@helpers/hotModule';
import WeakRefSet from '@helpers/weakRefSet';
import {getScamTopicId, subscribeScamIndex} from '@lib/scamGram/index';
import type {User} from '@layer';
import './warnings.scss';

// Peer titles can outlive a render, move between windows, or have no middleware (e.g. a dialog row).
const titles = new WeakRefSet<PeerTitle>();
const collected = new FinalizationRegistry<WeakRef<PeerTitle>>((ref) => titles.delete(ref));
const titleTopics = new WeakMap<PeerTitle, {peerId: PeerId, topicId?: number}>();

export function watchScamTitle(title: PeerTitle, peerId: PeerId) {
  if(!titleTopics.has(title)) collected.register(title, titles.track(title));
  titleTopics.set(title, {peerId, topicId: getScamTopicId(peerId)});
}

hotEffect(import.meta.hot, () => subscribeScamIndex(() => titles.forEachLive((title) => {
  const {peerId, topicId} = titleTopics.get(title);
  if(title.options.withIcons && getScamTopicId(peerId) !== topicId) {
    void title.update();
  }
})));

export function bindScamBubble(
  bubble: HTMLElement,
  senderId: PeerId,
  middleware: Middleware,
  nameRow?: HTMLElement,
  flags?: User.user['pFlags']
) {
  let topicId = getScamTopicId(senderId);
  let badge: HTMLElement;
  const render = () => {
    bubble.classList.toggle('scamgram-warning', !!topicId || !!flags?.scam);
    if(!nameRow) return;
    badge?.remove();
    badge = generateFakeIcon(flags, topicId);
    if(badge) nameRow.append(badge);
  };
  if(topicId || flags?.scam || flags?.fake) render();
  if(!senderId) return;
  middleware.onDestroy(subscribeScamIndex(() => {
    const next = getScamTopicId(senderId);
    if(next === topicId) return;
    topicId = next;
    render();
  }));
}

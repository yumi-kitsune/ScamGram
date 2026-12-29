import generateFakeIcon from '@components/generateFakeIcon';
import type PeerTitle from '@components/peerTitle';
import Modes from '@config/modes';
import type {Middleware} from '@helpers/middleware';
import {hotEffect} from '@helpers/hotModule';
import WeakRefSet from '@helpers/weakRefSet';
import I18n, {_i18n} from '@lib/langPack';
import {getScamTopicId, SCAM_TRACKING_USERNAME, subscribeScamIndex} from '@lib/scamGram/index';
import type {User} from '@layer';
import './warnings.scss';

export function getScamBadge(flags?: User.user['pFlags'], topicId?: number) {
  if(!topicId) return flags?.scam || flags?.fake ? generateFakeIcon(flags.scam) : undefined;

  const link = document.createElement('a');
  link.classList.add('badge-fake');
  _i18n(link, 'ScamMessage');
  link.href = `#@${SCAM_TRACKING_USERNAME}?thread=${topicId}`;
  link.title = I18n.format('ScamGram.OpenListing', true);
  link.setAttribute('aria-label', link.title);
  link.dataset.dialogListAction = '';
  if(!Modes.a11y) link.tabIndex = -1;
  // The chat list acts on mousedown, the bubble and profile on click. Let only the link act.
  link.addEventListener('mousedown', (event) => event.stopPropagation());
  link.addEventListener('click', (event) => event.stopPropagation());
  return link;
}

// Peer titles can outlive a render, move between windows, or have no middleware (e.g. a dialog row).
const titles = new WeakRefSet<PeerTitle>();
const collected = new FinalizationRegistry<WeakRef<PeerTitle>>((ref) => titles.delete(ref));
const titleTopics = new WeakMap<PeerTitle, {peerId: PeerId, topicId?: number}>();

export function watchScamTitle(title: PeerTitle, peerId: PeerId) {
  if(!titleTopics.has(title)) collected.register(title, titles.track(title));
  titleTopics.set(title, {peerId, topicId: getScamTopicId(peerId)});
}

hotEffect(import.meta.hot, () => subscribeScamIndex(() => titles.forEachLive((title) => {
  const {peerId, topicId} = titleTopics.get(title)!;
  if(title.options.withIcons && getScamTopicId(peerId) !== topicId) {
    void title.update();
  }
})));

export function bindScamBubble(
  bubble: HTMLElement,
  senderId: PeerId | undefined,
  middleware: Middleware,
  nameRow?: HTMLElement,
  flags?: User.user['pFlags']
) {
  let topicId = senderId ? getScamTopicId(senderId) : undefined;
  let badge: HTMLElement | undefined;
  const render = () => {
    bubble.classList.toggle('scamgram-warning', !!topicId || !!flags?.scam);
    if(!nameRow) return;
    badge?.remove();
    badge = getScamBadge(flags, topicId);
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

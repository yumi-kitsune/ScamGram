import Modes from '@config/modes';
import I18n, {_i18n} from '@lib/langPack';
import {SCAM_TRACKING_USERNAME} from '@lib/scamGram/index';

export default function generateFakeIcon(flags: {scam?: boolean, fake?: boolean}, topicId?: number) {
  if(!topicId && !flags?.scam && !flags?.fake) return;

  const badge = document.createElement(topicId ? 'a' : 'span');
  badge.classList.add('badge-fake');
  _i18n(badge, topicId || flags.scam ? 'ScamMessage' : 'FakeMessage');
  if(topicId) {
    const link = badge as HTMLAnchorElement;
    link.href = `#@${SCAM_TRACKING_USERNAME}?thread=${topicId}`;
    link.title = I18n.format('ScamGram.OpenListing', true);
    link.setAttribute('aria-label', link.title);
    link.dataset.dialogListAction = '';
    if(!Modes.a11y) link.tabIndex = -1;
    // The chat list acts on mousedown, the bubble and profile on click. Let only the link act.
    link.addEventListener('mousedown', (event) => event.stopPropagation());
    link.addEventListener('click', (event) => event.stopPropagation());
  }
  return badge;
}

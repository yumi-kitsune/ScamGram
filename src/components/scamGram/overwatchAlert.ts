import Button from '@components/button';
import {getOverlayRoot} from '@helpers/appWindow';
import labelControl from '@helpers/dom/labelControl';
import apiManagerProxy from '@lib/apiManagerProxy';
import getPeerActiveUsernames from '@appManagers/utils/peers/getPeerActiveUsernames';
import {getUserSortName} from '@appManagers/utils/users/sortContacts';
import {i18n} from '@lib/langPack';
import {sameOverwatchAlert, type OverwatchAlert} from '@lib/scamGram/overwatchState';
import type {OverwatchReplyError} from '@components/scamGram/overwatchReply';
import './overwatchAlert.scss';

export function mountOverwatchAlert() {
  const root = getOverlayRoot();
  const doc = root.ownerDocument;
  const notice = doc.createElement('aside');
  notice.className = 'scamgram-overwatch-alert';
  const heading = doc.createElement('strong');
  heading.append(i18n('ScamGram.Overwatch.Alert'));
  labelControl(notice, heading);
  const pending = doc.createElement('span');
  const summary = doc.createElement('div');
  summary.setAttribute('role', 'status');
  const errorText = doc.createElement('div');
  errorText.setAttribute('role', 'status');
  const actions = doc.createElement('div');
  const address = Button('btn-transparent', {text: 'ScamGram.Overwatch.Address'});
  const dismiss = Button('btn-transparent', {text: 'ScamGram.Overwatch.Dismiss'});
  actions.className = 'scamgram-overwatch-actions';
  actions.append(address, dismiss);
  notice.append(heading, pending, summary, errorText, actions);

  const name = (text: string) => {
    const label = doc.createElement('bdi');
    label.textContent = text;
    return label;
  };

  let current: OverwatchAlert | undefined;
  let lastCount: number;
  let lastError: OverwatchReplyError | undefined;
  return {
    show(alert: OverwatchAlert, count: number, busy: boolean, error: OverwatchReplyError | undefined,
      onAddress: () => void, onDismiss: () => void) {
      if(!notice.isConnected) (doc.getElementById('page-chats') ?? root).append(notice);
      if(!sameOverwatchAlert(alert, current)) {
        current = alert;
        const user = apiManagerProxy.getUser(alert.userId);
        const sender = user && (getUserSortName(user) || getPeerActiveUsernames(user)[0]);
        const chat = apiManagerProxy.getChat(alert.peerId.toChatId());
        summary.replaceChildren(i18n(alert.kind === 'join' ? 'ScamGram.Overwatch.Join' : 'ScamGram.Overwatch.Message', [
          name(sender || String(alert.userId)), name(chat?.title || String(alert.peerId.toChatId()))
        ]));
      }
      if(count !== lastCount) {
        lastCount = count;
        pending.replaceChildren(...(count > 1 ? [i18n('ScamGram.Overwatch.Pending', [count])] : []));
      }
      if(error !== lastError) {
        lastError = error;
        const messages = {
          draft: 'ScamGram.Overwatch.DraftConflict',
          missing: 'ScamGram.Overwatch.Missing',
          unavailable: 'ScamGram.Overwatch.Unavailable'
        } as const;
        errorText.replaceChildren(...(error ? [i18n(messages[error])] : []));
      }
      address.disabled = busy || error === 'missing';
      dismiss.disabled = busy;
      address.onclick = onAddress;
      dismiss.onclick = onDismiss;
    },
    destroy() {
      notice.remove();
    }
  };
}

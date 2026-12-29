import type {Message} from '@layer';
import type createManagers from '@appManagers/createManagers';
import {REPLIES_PEER_ID, SERVICE_PEER_ID} from '@appManagers/constants';
import Modes from '@config/modes';
import {isListedScammer, isScamIndexLive, loadScamIndex} from '@lib/scamGram/index';

type Managers = Pick<Awaited<ReturnType<typeof createManagers>>,
  'apiUpdatesManager' | 'appPeersManager' | 'appMessagesManager' | 'appUsersManager' | 'appProfileManager' | 'appStateManager'>;

export function watchScamContacts(managers: Managers) {
  if(Modes.test) return;
  const {apiUpdatesManager, appMessagesManager, appPeersManager, appStateManager, appProfileManager, appUsersManager} = managers;
  let queue = Promise.resolve();

  async function handle(peerId: PeerId, message?: Message.message) {
    const state = await appStateManager.getState();
    const date = state.scamGramFirstContacts?.[peerId]?.date ?? message?.date;
    if(date === undefined) return;
    const enabled = () => state.scamGramAutoReportSince > 0 && date >= state.scamGramAutoReportSince;
    if(!appPeersManager.peerId || !enabled()) return;
    await loadScamIndex();
    const listed = () => isScamIndexLive() && isListedScammer(peerId);
    if(!listed()) return;

    const processContact = async() => {
      // A dedicated worker can briefly overlap the previous tab during a handover.
      // Read the account's ledger inside the lock before either Telegram call.
      const [storedConsent, storedLedger] = await Promise.all([
        appStateManager.storage.get('scamGramAutoReportSince', false),
        appStateManager.storage.get('scamGramFirstContacts', false)
      ]);
      if(!storedConsent || date < storedConsent) return;
      const ledger = storedLedger ?? state.scamGramFirstContacts;
      let contact = ledger[peerId];
      if(!enabled() || !listed() || (contact?.blocked && (contact.reported || contact.reportUnavailable))) return;
      const save = () => appStateManager.pushToState('scamGramFirstContacts', ledger);
      if(!contact) {
        if(!message) return;
        // Include the triggering message and the message immediately before it, even
        // if several updates arrived together or this worker has never opened the chat.
        const {messages} = await appMessagesManager.requestHistory({peerId, offsetId: message.id, addOffset: -1, limit: 2});
        if(!messages.some((entry) => entry._ === 'message' && entry.id === message.id) ||
          messages.some((entry) => entry.id < message.id)) return;
        const settings = await appProfileManager.getPeerSettings(peerId);
        if(!enabled() || !listed()) return;
        contact = ledger[peerId] = {date, reportUnavailable: settings.pFlags.report_spam ? undefined : true};
        await save();
      }
      // Blocking may remove Telegram's report option. Finish that call first and
      // persist it separately so a failed block never causes a second report.
      let reportError: unknown;
      if(!contact.reported && !contact.reportUnavailable && enabled() && listed()) {
        try {
          if(await appMessagesManager.reportSpam(peerId)) contact.reported = true;
          else contact.reportUnavailable = true;
        } catch(error) {
          const type = (error as ApiError)?.type;
          if(type === 'PEER_ID_INVALID' || type === 'MSG_ID_INVALID') contact.reportUnavailable = true;
          else reportError = error;
        }
        await save();
      }
      if(!contact.blocked && enabled() && listed()) {
        await appUsersManager.toggleBlock(peerId, true);
        contact.blocked = true;
        await save();
      }
      if(reportError) throw reportError;
    };

    if(navigator.locks) {
      await navigator.locks.request('scamgram-first-contact-' + appPeersManager.peerId, processContact);
    } else {
      await processContact();
    }
  }

  function enqueue(peerId: PeerId, message?: Message.message, retry = true) {
    queue = queue.then(() => handle(peerId, message)).catch((error) => {
      appMessagesManager.log.warn('ScamGram first contact', error?.type ?? error?.name);
      if(retry) {
        const floodWait = Number(/_WAIT_(\d+)/.exec(error?.type)?.[1]) || 0;
        setTimeout(() => enqueue(peerId, message, false), Math.max(60, floodWait + 1) * 1000);
      }
    });
    return queue;
  }

  apiUpdatesManager.addEventListener('updateNewMessage', ({message}) => {
    // The message manager has normalized the sender, dialog and timestamp by now.
    if(message._ !== 'message' || message.peer_id._ !== 'peerUser' || message.pFlags.out ||
      message.pFlags.is_outgoing || message.pFlags.local || !Number.isSafeInteger(message.id) || message.id <= 0) return;
    const peerId = message.peerId;
    if(!peerId || peerId !== message.fromId || peerId === appPeersManager.peerId ||
      peerId === SERVICE_PEER_ID || peerId === REPLIES_PEER_ID) return;
    return enqueue(peerId, message);
  });

  // A blocked sender cannot send a new update. Resume unfinished first contacts
  // after a worker restart even if no further messages ever arrive.
  return appStateManager.getState().then((state) => {
    if(state.scamGramAutoReportSince) {
      for(const [id, contact] of Object.entries(state.scamGramFirstContacts)) {
        if(!contact.blocked || !(contact.reported || contact.reportUnavailable)) enqueue(+id);
      }
    }
    return queue;
  }).catch((error) => appMessagesManager.log.warn('ScamGram first contact', error?.type ?? error?.name));
}

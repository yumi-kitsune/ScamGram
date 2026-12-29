import Button from '@components/button';
import SortedUserList from '@components/sortedUserList';
import type {Middleware} from '@helpers/middleware';
import pause from '@helpers/schedulers/pause';
import type {ChannelParticipant, ChatParticipant} from '@layer';
import apiManagerProxy from '@lib/apiManagerProxy';
import {i18n} from '@lib/langPack';
import type {AppManagers} from '@lib/managers';
import {loadScamIndex, subscribeScamIndex} from '@lib/scamGram/index';
import {getMemberScanPriority, loadMemberScan, rankScannedMembers, type ScannedMember} from '@lib/scamGram/memberScan';
import {formatMemberScanReport} from '@lib/scamGram/memberScanReport';
import mountScanReport from '@components/scamGram/scanReport';
import '@components/scamGram/scanMemberList.scss';

type Participant = ChatParticipant | ChannelParticipant;

export default class ScanMemberList extends SortedUserList {
  public mountScanMode({chatId, managers, middleware, participants, renderParticipants}: {
    chatId: ChatId,
    managers: AppManagers,
    middleware: Middleware,
    participants: Map<PeerId, Participant>,
    renderParticipants: (rows: Participant[], isCurrent: () => boolean) => Promise<void>
  }) {
    const bar = document.createElement('div');
    bar.className = 'scamgram-scan-bar';
    const button = Button('btn-transparent', {text: 'ScamGram.ScanMode'});
    button.setAttribute('aria-pressed', 'false');
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    bar.append(button, status);
    this.list.parentElement?.before(bar);

    let session: ReturnType<Middleware['create']> | undefined;
    let scanned: Map<PeerId, ScannedMember> | undefined;
    const nativeIndex = this.getIndex;
    this.getIndex = async(element) => {
      const presence = await nativeIndex(element);
      if(!session) return presence;
      const id = element.id;
      const member = scanned?.get(id);
      const participant = participants.get(id) ?? member?.participant;
      if(!participant) return presence;
      const flags = apiManagerProxy.getUser(id.toUserId())?.pFlags;
      const priority = getMemberScanPriority({
        peerId: id,
        participant,
        telegramScam: flags ? !!flags.scam : !!member?.telegramScam,
        contact: flags ? !!flags.contact : !!member?.contact
      });
      // Telegram's presence index is a 32-bit timestamp. Keep its order within each tier.
      return priority * 2 ** 32 + presence;
    };

    const stop = () => {
      session?.destroy();
      session = undefined;
      scanned = undefined;
      button.setAttribute('aria-pressed', 'false');
      status.replaceChildren();
    };
    const toggle = async() => {
      if(session) {
        stop();
        this.updateList();
        return;
      }
      session = middleware.create();
      const isCurrent = session.get();
      button.setAttribute('aria-pressed', 'true');
      status.replaceChildren(i18n('Loading'));
      const failed = () => {
        if(!isCurrent()) return;
        stop();
        this.updateList();
        status.replaceChildren(i18n('ScamGram.ScanFailed'));
      };
      try {
        const ready = Promise.all([loadMemberScan(chatId, managers, isCurrent), loadScamIndex()]);
        const chatTitle = apiManagerProxy.getChat(chatId)?.title;
        const report = ready.then(([members]) => formatMemberScanReport(chatTitle, members));
        void mountScanReport(bar, report, isCurrent).catch(failed);
        const [members] = await ready;
        if(!isCurrent()) return;
        scanned = new Map(members.map((member) => [member.peerId, member]));
        const revealed = new Set(this.getAll().keys());
        const update = async() => {
          const ranked = rankScannedMembers(members);
          // Ordinary rows keep loading on scroll. Only pull priority rows into view early.
          const extra = ranked.filter((member) => getMemberScanPriority(member) && !revealed.has(member.peerId));
          for(let offset = 0; offset < extra.length && isCurrent(); offset += 50) {
            const batch = extra.slice(offset, offset + 50).filter(({peerId}) => !revealed.has(peerId));
            batch.forEach(({peerId}) => revealed.add(peerId));
            await renderParticipants(batch.filter(({peerId}) => !this.has(peerId)).map(({participant}) => participant), isCurrent);
            if(offset + 50 < extra.length) await pause(0);
          }
          if(isCurrent()) this.updateList();
        };
        isCurrent.onClean(subscribeScamIndex(() => { void update().catch(failed); }));
        await update();
        if(isCurrent()) status.replaceChildren(i18n('ScamGram.MembersChecked', [members.length]));
      } catch(err) {
        failed();
      }
    };
    button.addEventListener('click', toggle);
    middleware.onClean(() => {
      stop();
      button.removeEventListener('click', toggle);
      bar.remove();
    });
  }
}

import type {ChannelParticipant, ChatParticipant} from '@layer';
import type {AppManagers} from '@lib/managers';
import apiManagerProxy from '@lib/apiManagerProxy';
import getParticipantPeerId from '@appManagers/utils/chats/getParticipantPeerId';
import {isBannedParticipant} from '@appManagers/utils/chats/isBannedParticipant';
import {isParticipantAdmin} from '@appManagers/utils/chats/isParticipantAdmin';
import getPeerActiveUsernames from '@appManagers/utils/peers/getPeerActiveUsernames';
import {getUserSortName} from '@appManagers/utils/users/sortContacts';
import {isListedScammer} from '@lib/scamGram/index';

const PAGE_SIZE = 200;
const SCAN_LIMIT = 1000;

export type ScannedMember = {
  peerId: PeerId,
  participant: ChannelParticipant | ChatParticipant,
  telegramScam: boolean,
  contact: boolean,
  displayName?: string,
  username?: string
};

export async function loadMemberScan(chatId: ChatId, managers: AppManagers, isActive: () => boolean): Promise<ScannedMember[]> {
  const members: ScannedMember[] = [];
  const seen = new Set<PeerId>();
  let offset = 0;
  while(offset < SCAN_LIMIT && isActive()) {
    const limit = Math.min(PAGE_SIZE, SCAN_LIMIT - offset);
    const page = await managers.appProfileManager.getParticipants({id: chatId, offset, limit});
    if(!isActive()) return [];

    const users = new Map(page._ === 'channels.channelParticipants' ?
      page.users.map((user) => [user.id.toPeerId(false), user] as const) : []);
    const previousSize = seen.size;
    // A basic group returns its entire roster in one response, regardless of limit.
    for(const participant of page.participants.slice(0, SCAN_LIMIT - offset)) {
      const peerId = getParticipantPeerId(participant);
      if(!(peerId > 0) || seen.has(peerId)) continue;
      seen.add(peerId);
      if(participant._ === 'channelParticipantLeft' || isBannedParticipant(participant)) continue;
      const pageUser = users.get(peerId);
      // Web K retains a full cached user when Telegram sends a minimal one.
      const user = !pageUser || (pageUser._ === 'user' && pageUser.pFlags.min) ?
        apiManagerProxy.getUser(peerId.toUserId()) ?? pageUser : pageUser;
      if(user?._ !== 'user' || user.pFlags.deleted) continue;
      members.push({
        peerId, participant, telegramScam: !!user.pFlags.scam, contact: !!user.pFlags.contact,
        displayName: getUserSortName(user), username: getPeerActiveUsernames(user)[0]
      });
    }

    // The server offset counts all returned participants, including overlaps and filtered rows.
    offset += page.participants.length;
    if(page._ === 'chatParticipants' || offset >= page.count ||
      page.participants.length < limit || seen.size === previousSize) break;
  }
  return members;
}

export function getMemberScanPriority(member: ScannedMember): number {
  if(member.telegramScam || isListedScammer(member.peerId)) return 3;
  if(isParticipantAdmin(member.participant)) return 2;
  if(member.contact) return 1;
  return 0;
}

export function rankScannedMembers(members: ScannedMember[]): ScannedMember[] {
  const byPriority: ScannedMember[][] = [[], [], [], []];
  for(const member of members) {
    byPriority[getMemberScanPriority(member)].push(member);
  }
  return byPriority.reverse().flat();
}

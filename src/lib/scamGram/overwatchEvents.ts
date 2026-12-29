import type {Chat, Message} from '@layer';
import type {MyMessage} from '@appManagers/appMessagesManager';
import getMessageThreadId from '@appManagers/utils/messages/getMessageThreadId';
import Modes from '@config/modes';
import noop from '@helpers/noop';
import apiManagerProxy from '@lib/apiManagerProxy';
import rootScope from '@lib/rootScope';
import {getScamGramMessageSender} from '@lib/scamGram/messageSender';

export type OverwatchEvent = {
  peerId: PeerId,
  mid: number,
  userId: number,
  threadId?: number,
  kind: 'join' | 'message',
  date: number
};

function joinedUsers(message: Message.messageService) {
  const action = message.action;
  switch(action._) {
    case 'messageActionChatAddUser':
    case 'messageActionChatAddUsers':
      return action.users || [];
    // Web K normalizes a one-member add by that same user into Joined or Return.
    case 'messageActionChatJoined':
    case 'messageActionChatReturn':
    case 'messageActionChatJoinedByLink':
    case 'messageActionChatJoinedByRequest':
    case 'messageActionChatJoinedViaCommunity':
      return [message.fromId];
    default:
      return [];
  }
}

export function getOverwatchEvents(message: MyMessage, chat: Chat | undefined, myId: PeerId): OverwatchEvent[] {
  if(!myId || !message.peerId || message.peerId >= 0 || !message.mid || !Number.isSafeInteger(message.mid) || message.mid <= 0 ||
    ('deleted' in message && message.deleted) || message.pFlags.local || message.pFlags.is_outgoing || message.pFlags.post) return [];

  const isGroup = message.peer_id._ === 'peerChat' ||
    (message.peer_id._ === 'peerChannel' && chat?._ === 'channel' && chat.pFlags.megagroup && !chat.pFlags.monoforum);
  if(!isGroup) return [];

  const userIds = message._ === 'messageService' ? joinedUsers(message) : [getScamGramMessageSender(message, myId)];
  const isForum = chat?._ === 'channel' && chat.pFlags.forum;
  const threadId = isForum ? getMessageThreadId(message, {isForum}) : undefined;
  const events: OverwatchEvent[] = [];
  for(const userId of new Set(userIds.map(Number))) {
    if(Number.isSafeInteger(userId) && userId > 0 && userId !== myId) {
      events.push({peerId: message.peerId, mid: message.mid, userId, threadId,
        kind: message._ === 'messageService' ? 'join' : 'message', date: message.date});
    }
  }
  return events;
}

export function subscribeOverwatchEvents(onEvent: (event: OverwatchEvent) => void) {
  if(Modes.test) return noop;
  // The worker publishes new messages to this tab for its current account, including unopened chats.
  // Fetching older history does not emit this event.
  const onMessage = (message: MyMessage) => {
    if(!message.peerId || message.peerId >= 0) return;
    const chat = apiManagerProxy.getChat(message.peerId.toChatId());
    getOverwatchEvents(message, chat, rootScope.myId).forEach(onEvent);
  };
  rootScope.addEventListener('history_multiappend', onMessage);
  return () => rootScope.removeEventListener('history_multiappend', onMessage);
}

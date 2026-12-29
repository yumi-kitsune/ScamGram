import type {ChatRights} from '@appManagers/appChatsManager';
import type {MyMessage} from '@appManagers/appMessagesManager';
import type {Middleware} from '@helpers/middleware';
import type {AppManagers} from '@lib/managers';
import {getScamTopicId, loadScamIndex, SCAM_TRACKING_USERNAME} from '@lib/scamGram/index';
import {getScamGramMessageSender} from '@lib/scamGram/messageSender';

export function getScamForwardSuggestion(messages: (MyMessage | undefined)[], myId: PeerId, managers: AppManagers, actions: ChatRights[]) {
  const sender = getScamGramMessageSender(messages[0], myId);
  if(!sender || !messages.every((message) => getScamGramMessageSender(message, myId) === sender)) return;

  return async(middleware: Middleware) => {
    await loadScamIndex();
    const topicId = getScamTopicId(sender);
    if(!topicId || !middleware()) return;

    const group = await managers.appUsersManager.resolveUsername(SCAM_TRACKING_USERNAME);
    if(group?._ !== 'channel' || !group.pFlags.forum || !middleware()) return;
    const peerId = group.id.toPeerId(true);
    const threadId = await managers.appMessagesIdsManager.generateMessageId(topicId, group.id);
    const topic = await managers.dialogsStorage.getForumTopicOrReload(peerId, threadId);
    if(!topic || !middleware()) return;

    const canSend = await Promise.all(actions.map((action) => managers.appMessagesManager.canSendToPeer(peerId, threadId, action)));
    if(canSend.every(Boolean)) return {peerId, threadId, subtitle: '@' + SCAM_TRACKING_USERNAME};
  };
}

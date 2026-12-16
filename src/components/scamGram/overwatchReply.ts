import {getAccountSession, isSessionLeaving} from '@lib/accounts/getCurrentAccount';
import {getScamTopicUrl} from '@lib/scamGram/index';
import {hotReloadGuard} from '@lib/solidjs/hotReloadGuardProvider';

type Target = {peerId: PeerId, mid: number, threadId?: number, topicId: number};
export type OverwatchReplyError = 'draft' | 'missing' | 'unavailable';
type ReplyResult = 'ready' | OverwatchReplyError;

export async function addressOverwatchAlert({peerId, mid, threadId, topicId}: Target, isCurrent: () => boolean): Promise<ReplyResult> {
  const session = getAccountSession();
  const active = () => isCurrent() && !isSessionLeaving(session);
  const im = hotReloadGuard.appImManager;
  if(!active() || !im || !Number.isSafeInteger(topicId) || topicId <= 0) return 'unavailable';

  try {
    const opened = await im.setInnerPeer({peerId, threadId, lastMsgId: mid});
    const chat = im.chat;
    if(!active() || chat?.peerId !== peerId || chat.threadId !== threadId) return 'unavailable';
    const inChat = chat.middlewareHelper.get(() => active() && im.chat === chat);
    // On a narrow screen the first navigation can just bring the already-open chat to the front.
    if(opened === false) await chat.setMessageId({lastMsgId: mid});
    await chat.setPeerPromise;
    if(!inChat()) return 'unavailable';

    const [message, savedDraft] = await Promise.all([
      chat.managers.appMessagesManager.reloadMessage(peerId, mid),
      chat.managers.appDraftsManager.getDraft(peerId, threadId)
    ]);
    if(!inChat()) return 'unavailable';
    if(!message) {
      const missing = await chat.managers.appMessagesManager.isMessageKnownUnavailable(peerId, mid);
      return missing && inChat() ? 'missing' : 'unavailable';
    }
    if(message.peerId !== peerId || message.mid !== mid) return 'unavailable';
    if('deleted' in message && message.deleted) return 'missing';
    const input = chat.input;
    if(!input?.messageInput || !input.canSendPlain()) return 'unavailable';
    // A saved draft can still be restoring into the field when an unopened chat first becomes visible.
    if(savedDraft || input.getCurrentInputAsDraft() || input.helperType || input.forwarding || input.recordingOrDictating || input.suggestedPost) {
      return 'draft';
    }

    // With the resolved message the native reply helper is set synchronously, in the composer just checked above.
    await input.initMessageReply(input.getChatInputReplyToFromMessage(message), false, message);
    if(!inChat() || input.replyToMsgId !== mid) return 'unavailable';
    if(!input.isInputEmpty()) return 'draft';
    const prefix = 'Hey, this is a ';
    const label = 'listed scammer';
    const url = getScamTopicUrl(topicId);
    // Keep the reply visible in the composer. The link to the listing stays in the text.
    input.suppressWebPagePreview(url);
    return input.setInputValue({
      text: prefix + label,
      entities: [{_: 'messageEntityTextUrl', url, offset: prefix.length, length: label.length}]
    }) ? 'ready' : 'unavailable';
  } catch(err) {
    return 'unavailable';
  }
}

import type {Message} from '@layer';

export function getScamGramMessageSender(message: Message | undefined, myId: PeerId): PeerId | undefined {
  if(message?._ !== 'message' || !message.fromId || message.fromId <= 0 || message.fromId === myId) return;
  // An outgoing DM without from_id can have the recipient as its normalized fromId.
  // In Saved Messages, Web K instead derives fromId from the saved sender, including hidden senders.
  if(message.pFlags.out && message.peerId !== myId) return;
  return message.fromId;
}

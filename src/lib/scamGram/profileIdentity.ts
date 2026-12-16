import getPeerActiveUsernames from '@appManagers/utils/peers/getPeerActiveUsernames';
import {getUserSortName} from '@appManagers/utils/users/sortContacts';
import {T_ME} from '@helpers/copyContact';
import type {Chat, MessageEntity, User} from '@layer';
import I18n from '@lib/langPack';
import parseEntities from '@lib/richTextProcessor/parseEntities';

function singleLineName(name: string) {
  return (name || '').replace(/\p{Bidi_Control}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
}

export function reportName(name: string) {
  // In plain text a display name could turn into a link to a different account.
  let text = singleLineName(name);
  for(const entity of parseEntities(text).reverse()) {
    if(entity._ !== 'messageEntityUrl' && entity._ !== 'messageEntityEmail' && entity._ !== 'messageEntityMention') continue;
    const end = entity.offset + entity.length;
    text = text.slice(0, entity.offset) + text.slice(entity.offset, end).replace(/[.:@]/g, '[$&]') + text.slice(end);
  }
  return text;
}

export function formatProfileIdentity(peer: User | Chat) {
  if(!peer || peer._ === 'userEmpty' || peer._ === 'chatEmpty') return;

  const prefix = peer.id + ' --- ';
  const username = getPeerActiveUsernames(peer)[0];
  const name = peer._ === 'user' ?
    singleLineName(getUserSortName(peer)) || (peer.pFlags.deleted ? I18n.format('HiddenName', true) : username) :
    username ? singleLineName(peer.title) || username : reportName(peer.title);
  if(!name) return;

  const range = {offset: prefix.length, length: name.length};
  const entities: MessageEntity[] = [];
  if(peer._ === 'user') {
    entities.push({_: 'messageEntityMentionName', user_id: peer.id, ...range});
  } else if(username) {
    entities.push({_: 'messageEntityTextUrl', url: T_ME + username, ...range});
  }

  return {text: prefix + name, entities};
}

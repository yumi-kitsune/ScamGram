import I18n from '@lib/langPack';
import parseEntities from '@lib/richTextProcessor/parseEntities';
import {getScamTopicId, getScamTopicUrl, isScamIndexLive} from '@lib/scamGram/index';
import type {ScannedMember} from '@lib/scamGram/memberScan';

function reportName(name: string) {
  // A display name can contain line breaks, direction overrides or its own clickable links.
  let text = (name || '').replace(/\p{Bidi_Control}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  for(const entity of parseEntities(text).reverse()) {
    if(entity._ !== 'messageEntityUrl' && entity._ !== 'messageEntityEmail' && entity._ !== 'messageEntityMention') continue;
    const end = entity.offset + entity.length;
    text = text.slice(0, entity.offset) + text.slice(entity.offset, end).replace(/[.:@]/g, '[$&]') + text.slice(end);
  }
  return text;
}

export function formatMemberScanReport(chatTitle: string, members: readonly ScannedMember[]) {
  const entries: string[] = [];
  for(const member of members) {
    const topicId = getScamTopicId(member.peerId);
    if(!topicId && !member.telegramScam) continue;
    const name = reportName(member.displayName);
    const username = member.username && /^[a-zA-Z0-9_]+$/.test(member.username) ? '@' + member.username : '';
    const identity = [name, username, 'ID ' + member.peerId].filter(Boolean).join(' · ');
    const lines = [`${entries.length + 1}. ${identity}`];
    if(member.telegramScam) lines.push(I18n.format('ScamGram.ReportTelegramFlag', true));
    if(topicId) lines.push(`@ScamTracking · ${getScamTopicUrl(topicId)}`);
    entries.push(lines.join('\n'));
  }

  const title = [I18n.format('ScamGram.ReportTitle', true), reportName(chatTitle)].filter(Boolean).join(' — ');
  const counts = [
    I18n.format('ScamGram.MembersChecked', true, [members.length]),
    I18n.format('ScamGram.ReportFlagged', true, [entries.length])
  ];
  const header = [title, counts.join(' · ')];
  if(!isScamIndexLive()) header.push(I18n.format('ScamGram.ReportIndexUnavailable', true));
  return {text: [header.join('\n'), ...entries].join('\n\n'), flaggedCount: entries.length};
}

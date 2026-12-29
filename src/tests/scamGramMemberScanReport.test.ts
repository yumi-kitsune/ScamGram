// @vitest-environment ./src/tests/domEnv.ts
import {beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import lang from '@/lang';
import I18n from '@lib/langPack';
import {getScamTopicId, isScamIndexLive} from '@lib/scamGram/index';
import type {ScannedMember} from '@lib/scamGram/memberScan';
import {formatMemberScanReport} from '@lib/scamGram/memberScanReport';

vi.mock('@lib/scamGram/index', async(importOriginal) => ({
  ...await importOriginal<typeof import('@lib/scamGram/index')>(),
  getScamTopicId: vi.fn(),
  isScamIndexLive: vi.fn()
}));

function member(peerId: number, displayName: string, more: Partial<ScannedMember> = {}): ScannedMember {
  return {peerId, displayName, participant: {_: 'channelParticipant', user_id: peerId, date: 1},
    contact: false, telegramScam: false, ...more};
}

describe('the shareable member scan', () => {
  beforeAll(() => {
    I18n.applyLangPack({_: 'langPackDifference', from_version: 0, version: 0,
      lang_code: I18n.getLastRequestedLangCode(), strings: I18n.formatLocalStrings(lang)});
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(isScamIndexLive).mockReturnValue(true);
  });

  it('includes only flagged accounts, each with its own available evidence', () => {
    const topics = new Map([[101, 5], [404, 12]]);
    vi.mocked(getScamTopicId).mockImplementation((id) => topics.get(+id));
    const report = formatMemberScanReport('Book club', [
      member(101, 'Asha K', {username: 'asha_k'}), member(202, 'Ben', {contact: true}),
      member(303, 'Dani', {telegramScam: true}), member(404, '', {telegramScam: true})
    ]);
    expect(report).toEqual({flaggedCount: 3, text: [
      'ScamGram member scan — Book club\nChecked 4 members · 3 flagged',
      '1. Asha K · @asha_k · ID 101\n@ScamTracking · https://t.me/scamtrackinglist/5',
      '2. Dani · ID 303\nFlagged by Telegram',
      '3. ID 404\nFlagged by Telegram\n@ScamTracking · https://t.me/scamtrackinglist/12'
    ].join('\n\n')});
  });

  it('keeps names on one line and prevents names from supplying clickable evidence or redirection marks', () => {
    vi.mocked(getScamTopicId).mockReturnValue(7);
    const {text} = formatMemberScanReport('Charity\r\n  group', [
      member(88, 'نادية\u202E\nhttps://t.me/impostor @impostor', {username: 'fake\nhandle'})
    ]);
    expect(text).toContain('Charity group\n');
    expect(text).toContain('1. نادية ');
    expect(text).toContain(' · ID 88\n@ScamTracking · https://t.me/scamtrackinglist/7');
    expect(text.match(/https:\/\//g)).toHaveLength(1);
    expect(text).not.toMatch(/\u202e|@impostor|fake\nhandle/);
  });

  it('reports the checked sample and makes an unavailable list clear even when nothing matched', () => {
    const roster = [member(25, 'Private contact', {contact: true})];
    const current = formatMemberScanReport('Family', roster);
    expect(current).toEqual({text: 'ScamGram member scan — Family\nChecked 1 member · 0 flagged', flaggedCount: 0});
    vi.mocked(isScamIndexLive).mockReturnValue(false);
    expect(formatMemberScanReport('Family', roster).text).toBe(
      current.text + '\nThe latest @ScamTracking list could not be verified.'
    );
  });
});

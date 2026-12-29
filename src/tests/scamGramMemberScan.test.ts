import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {ChannelParticipant, ChannelsChannelParticipants, ChatParticipants, User} from '@layer';
import type {AppManagers} from '@lib/managers';
import '@helpers/peerIdPolyfill';
import {loadMemberScan, rankScannedMembers} from '@lib/scamGram/memberScan';
import {isListedScammer} from '@lib/scamGram/index';

const {getUser} = vi.hoisted(() => ({getUser: vi.fn()}));
vi.mock('@lib/apiManagerProxy', () => ({default: {getUser}}));
vi.mock('@lib/scamGram/index', () => ({isListedScammer: vi.fn(), loadScamIndex: vi.fn()}));

const chatId = 42;
const getParticipants = vi.fn();
const managers = {appProfileManager: {getParticipants}} as unknown as AppManagers;
const scan = (active = () => true) => loadMemberScan(chatId, managers, active);
const ids = (first: number, count: number) => Array.from({length: count}, (_, i) => first + i);
const user = (id: number, pFlags: User.user['pFlags'] = {}): User.user => ({_: 'user', id, pFlags});
const member = (id: number): ChannelParticipant.channelParticipant => ({_: 'channelParticipant', user_id: id, date: 1});
const page = (userIds: number[], count: number): ChannelsChannelParticipants.channelsChannelParticipants => ({
  _: 'channels.channelParticipants', count, participants: userIds.map(member), users: userIds.map((id) => user(id)), chats: []
});

describe('per-chat ScamGram member scan', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('ranks both scam flags above admins, contacts and other members, retaining peers in order within each tier', async() => {
    const data = page(ids(1, 8), 8);
    const adminRights = {_: 'chatAdminRights', pFlags: {}} as const;
    data.participants[1] = {_: 'channelParticipantAdmin', user_id: 2, pFlags: {}, promoted_by: 5, date: 1, admin_rights: adminRights};
    data.participants[3] = {_: 'channelParticipantAdmin', user_id: 4, pFlags: {}, promoted_by: 5, date: 1, admin_rights: adminRights};
    data.participants[4] = {_: 'channelParticipantCreator', user_id: 5, admin_rights: adminRights};
    data.users = [user(1), user(2, {contact: true}), user(3, {contact: true}), user(4, {scam: true}),
      user(5), user(6, {contact: true}), user(7, {contact: true}), user(8)];
    getParticipants.mockResolvedValue(data);
    vi.mocked(isListedScammer).mockImplementation((id) => +id === 6);
    const scanned = await scan();
    expect(rankScannedMembers(scanned).map((entry) => entry.peerId)).toEqual([4, 6, 2, 5, 3, 7, 1, 8]);
    expect(getParticipants).toHaveBeenCalledTimes(1);
    vi.mocked(isListedScammer).mockReturnValue(false);
    expect(rankScannedMembers(scanned).map((entry) => entry.peerId)).toEqual([4, 2, 5, 3, 6, 7, 1, 8]);
  });

  it('requests only the selected chat, in pages of 200 up to the first 1,000 returned entries', async() => {
    getParticipants.mockImplementation(async({offset, limit}) => page(ids(offset + 1, limit), 100_000));
    const scanned = await scan();
    const requests = getParticipants.mock.calls.map(([{id, offset, limit}]) => [id, offset, limit]);
    expect(requests).toEqual([0, 200, 400, 600, 800].map((offset) => [chatId, offset, 200]));
    expect(scanned.map((entry) => entry.peerId)).toEqual(ids(1, 1000));
  });

  it('keeps the display name and an active public username from the scanned user', async() => {
    const data = page([42], 1);
    data.users = [{...user(42), first_name: 'Asha', last_name: 'K', usernames: [
      {_: 'username', username: 'oldname', pFlags: {}},
      {_: 'username', username: 'asha_k', pFlags: {active: true}}
    ]}];
    getParticipants.mockResolvedValue(data);
    expect(await scan()).toMatchObject([{peerId: 42, displayName: 'Asha K', username: 'asha_k'}]);
  });

  it('deduplicates overlapping pages and stops on a short page even when Telegram reports a larger total', async() => {
    getParticipants.mockResolvedValueOnce(page(ids(1, 200), 5000)).mockResolvedValueOnce(page([200, 201, 202], 5000));
    expect((await scan()).map((entry) => entry.peerId)).toEqual(ids(1, 202));
    expect(getParticipants).toHaveBeenCalledTimes(2);
  });

  it('stops when a full page repeats without adding any members', async() => {
    getParticipants.mockResolvedValue(page(ids(1, 200), 5000));
    expect(await scan()).toHaveLength(200);
    expect(getParticipants).toHaveBeenCalledTimes(2);
  });

  it('reads a basic group in one call and uses the cached user flags', async() => {
    const data: ChatParticipants.chatParticipants = {
      _: 'chatParticipants', chat_id: chatId, version: 1, participants: [
        {_: 'chatParticipant', user_id: 1, inviter_id: 3, date: 1},
        {_: 'chatParticipantCreator', user_id: 2},
        {_: 'chatParticipant', user_id: 3, inviter_id: 2, date: 1}
      ]
    };
    getParticipants.mockResolvedValue(data);
    getUser.mockImplementation((id: number) => user(id, {scam: id === 3 || undefined}));
    expect(rankScannedMembers(await scan()).map((entry) => entry.peerId)).toEqual([3, 2, 1]);
    expect(getParticipants).toHaveBeenCalledTimes(1);
  });

  it('uses full cached flags for minimal users and omits missing, deleted and departed accounts', async() => {
    const data = page(ids(1, 7), 7);
    data.users = [user(1), user(2, {min: true}), user(3, {min: true}), user(4, {deleted: true}),
      {_: 'userEmpty', id: 5}, user(7)];
    data.participants[6] = {_: 'channelParticipantLeft', peer: {_: 'peerUser', user_id: 7}};
    getParticipants.mockResolvedValue(data);
    const cache = new Map([[2, user(2, {contact: true})], [3, user(3, {scam: true})]]);
    getUser.mockImplementation((id: number) => cache.get(id));
    expect(rankScannedMembers(await scan()).map((entry) => entry.peerId)).toEqual([3, 2, 1]);
  });

  it('discards an in-flight result when the user leaves, without requesting the next page', async() => {
    let active = true;
    let finish!: (value: ReturnType<typeof page>) => void;
    getParticipants.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const pending = scan(() => active);
    await vi.waitFor(() => expect(getParticipants).toHaveBeenCalledTimes(1));
    active = false;
    finish(page(ids(1, 200), 1000));
    expect(await pending).toEqual([]);
    expect(getParticipants).toHaveBeenCalledTimes(1);
  });

  it('honors a Telegram refusal without making further requests', async() => {
    const error = new Error('CHAT_ADMIN_REQUIRED');
    getParticipants.mockRejectedValue(error);
    await expect(scan()).rejects.toBe(error);
    expect(getParticipants).toHaveBeenCalledTimes(1);
  });
});

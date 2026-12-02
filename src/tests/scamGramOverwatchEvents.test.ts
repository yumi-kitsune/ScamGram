import {describe, expect, it, vi} from 'vitest';
import type {Chat, Message, MessageAction, MessageReplyHeader} from '@layer';
import {GENERAL_TOPIC_ID} from '@appManagers/constants';
import {getOverwatchEvents, subscribeOverwatchEvents} from '@lib/scamGram/overwatchEvents';
import '@helpers/peerIdPolyfill';

const {getChat, addEventListener, removeEventListener} = vi.hoisted(() => ({
  getChat: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn()
}));
vi.mock('@lib/apiManagerProxy', () => ({default: {getChat}}));
vi.mock('@lib/rootScope', () => ({default: {myId: 11, addEventListener, removeEventListener}}));

const myId = 11;
const group = {_: 'channel', pFlags: {megagroup: true}} as Chat.channel;
const forum = {...group, pFlags: {megagroup: true, forum: true}} as Chat.channel;
const arrived: Message.message = {
  _: 'message', message: 'hello', id: 7, mid: 7, fromId: 22, peerId: -100, date: 123, pFlags: {},
  peer_id: {_: 'peerChannel', channel_id: 100}, from_id: {_: 'peerUser', user_id: 22}
};
const joined = (action: MessageAction): Message.messageService => ({...arrived, _: 'messageService', action});

describe('Overwatch message and join updates', () => {
  it('identifies the actual sender of a forward and keeps a normal reply in its group', () => {
    const reply_to: MessageReplyHeader = {_: 'messageReplyHeader', pFlags: {}, reply_to_msg_id: 3};
    const message: Message.message = {...arrived, reply_to, fwd_from: {
      _: 'messageFwdHeader', pFlags: {}, date: 99, from_id: {_: 'peerUser', user_id: 44}
    }};
    expect(getOverwatchEvents(message, group, myId)).toEqual([
      {userId: 22, peerId: -100, mid: 7, kind: 'message', date: 123, threadId: undefined}
    ]);
    expect(getOverwatchEvents({...message, peer_id: {_: 'peerChat', chat_id: 100}}, undefined, myId)).toHaveLength(1);
  });

  it('excludes private chats, broadcast channels, channel direct messages, anonymous and outgoing messages', () => {
    expect(getOverwatchEvents({...arrived, peerId: 9, peer_id: {_: 'peerUser', user_id: 9}}, group, myId)).toEqual([]);
    expect(getOverwatchEvents(arrived, {...group, pFlags: {broadcast: true}}, myId)).toEqual([]);
    expect(getOverwatchEvents(arrived, {...group, pFlags: {megagroup: true, monoforum: true}}, myId)).toEqual([]);
    expect(getOverwatchEvents({...arrived, fromId: -100}, group, myId)).toEqual([]);
    expect(getOverwatchEvents({...arrived, fromId: myId}, group, myId)).toEqual([]);
    for(const change of [{mid: 4.0001}, {deleted: true}, {pFlags: {local: true}}, {pFlags: {out: true}}] as const) {
      expect(getOverwatchEvents({...arrived, ...change}, group, myId)).toEqual([]);
    }
  });

  it('identifies each added member, excluding the inviter, this account and repeats', () => {
    const service = joined({_: 'messageActionChatAddUsers', users: [33, myId, 44, 33]});
    expect(getOverwatchEvents(service, group, myId).map(({userId}) => userId)).toEqual([33, 44]);
    const selfInvitedAnother = {...joined({_: 'messageActionChatAddUser', users: ['55']}), fromId: myId, pFlags: {out: true as const}};
    expect(getOverwatchEvents(selfInvitedAnother, group, myId).map(({userId, kind}) => [userId, kind])).toEqual([[55, 'join']]);
  });

  it('recognizes server and normalized self-join actions, using the joining account rather than an inviter or community', () => {
    const actions: MessageAction[] = [
      {_: 'messageActionChatJoinedByLink', inviter_id: 99}, {_: 'messageActionChatJoinedByRequest'},
      {_: 'messageActionChatJoinedViaCommunity', community_id: 99}, {_: 'messageActionChatJoined'}, {_: 'messageActionChatReturn'}
    ];
    for(const action of actions) {
      expect(getOverwatchEvents(joined(action), group, myId).map(({userId, kind}) => [userId, kind])).toEqual([[22, 'join']]);
    }
    for(const action of [{_: 'messageActionChatJoinedYou'}, {_: 'messageActionChatDeleteUser', user_id: 33}] as const) {
      expect(getOverwatchEvents(joined(action), group, myId)).toEqual([]);
    }
  });

  it('keeps the forum thread for both messages and service events, including General', () => {
    const reply_to: MessageReplyHeader = {_: 'messageReplyHeader', pFlags: {forum_topic: true}, reply_to_msg_id: 10, reply_to_top_id: 8};
    for(const message of [arrived, joined({_: 'messageActionChatJoinedByRequest'})]) {
      expect(getOverwatchEvents({...message, reply_to}, forum, myId)[0].threadId).toBe(8);
      expect(getOverwatchEvents(message, forum, myId)[0].threadId).toBe(GENERAL_TOPIC_ID);
    }
  });

  it('listens only for live active-account arrivals and releases that listener on stop', () => {
    const onEvent = vi.fn();
    const stop = subscribeOverwatchEvents(onEvent);
    const [[name, listener]] = addEventListener.mock.calls;
    expect(name).toBe('history_multiappend');
    getChat.mockReturnValue(group);
    listener(arrived);
    expect(onEvent.mock.calls[0][0]).toMatchObject({peerId: -100, userId: 22, mid: 7});
    stop();
    expect(removeEventListener).toHaveBeenCalledWith(name, listener);
  });
});

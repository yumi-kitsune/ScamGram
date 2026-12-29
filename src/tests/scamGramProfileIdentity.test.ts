// @vitest-environment ./src/tests/domEnv.ts
import {useChatInputEditorHarness} from '@/tests/helpers/chatInputEditorHarness';
import {dispatchPaste} from '@/tests/helpers/chatInputEditor';
import {AppMessagesManager} from '@appManagers/appMessagesManager';
import {AppUsersManager} from '@appManagers/appUsersManager';
import prepareTextWithEntitiesForCopying from '@helpers/prepareTextWithEntitiesForCopying';
import type {Chat, User} from '@layer';
import {formatProfileIdentity} from '@lib/scamGram/profileIdentity';

describe('ScamGram profile ID', () => {
  const {mountEditor} = useChatInputEditorHarness();

  it('pastes a user without a username as a native mention and resolves it for sending', () => {
    const user: User.user = {
      _: 'user', pFlags: {}, id: 9876543210, first_name: 'Alex 🦊', last_name: 'Chen',
      phone: '5550101', access_hash: 'local-only'
    };
    const {text, html} = prepareTextWithEntitiesForCopying(formatProfileIdentity(user)!);
    expect(text).toBe('9876543210 --- Alex 🦊 Chen');
    expect(html).not.toMatch(/5550101|local-only/);

    const {editor, input} = mountEditor();
    dispatchPaste(input, html, text);
    const {value, entities} = editor.getRichValue();
    const range = {offset: 15, length: 'Alex 🦊 Chen'.length};
    expect(value).toBe(text);
    expect(entities).toEqual([{_: 'messageEntityMentionName', user_id: String(user.id), ...range}]);

    const managers = {appUsersManager: Object.assign(new AppUsersManager(), {users: {[user.id]: user}})};
    expect(AppMessagesManager.prototype.getInputEntities.call(managers, entities)).toEqual([{
      _: 'inputMessageEntityMentionName', user_id: {_: 'inputUser', user_id: String(user.id), access_hash: user.access_hash}, ...range
    }]);
  });

  it('keeps the bot ID on the entire name, even with markup, RTL text and no last name', () => {
    const bot: User.user = {_: 'user', pFlags: {bot: true}, id: 42, username: 'examplebot', first_name: 'سارة\u202e\n<A&B>'};
    const {text, html} = prepareTextWithEntitiesForCopying(formatProfileIdentity(bot)!);
    const {editor, input} = mountEditor();
    dispatchPaste(input, html, text);
    expect(editor.getRichValue()).toMatchObject({
      value: '42 --- سارة <A&B>',
      entities: [{_: 'messageEntityMentionName', user_id: '42', offset: 7, length: 'سارة <A&B>'.length}]
    });
  });

  it('links only public chat titles and never treats a chat ID as a user ID', () => {
    const group: Chat.channel = {_: 'channel', pFlags: {megagroup: true}, id: 123, title: 'Club', date: 0, photo: {_: 'chatPhotoEmpty'}};
    expect(formatProfileIdentity(group)).toEqual({text: '123 --- Club', entities: []});
    expect(formatProfileIdentity({...group, username: 'club_chat'})).toEqual({
      text: '123 --- Club', entities: [{_: 'messageEntityTextUrl', url: 'https://t.me/club_chat', offset: 8, length: 4}]
    });
    expect(formatProfileIdentity({_: 'chatForbidden', id: 456, title: 'Club'})).toEqual({text: '456 --- Club', entities: []});
  });
});

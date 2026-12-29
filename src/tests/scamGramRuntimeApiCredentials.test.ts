// @vitest-environment ./src/tests/domEnv.ts
import {afterEach, describe, expect, it, vi} from 'vitest';
import App from '@config/app';
import {COMMON_STATE_INIT, STATE_INIT} from '@config/state';
import AppAccountManager from '@appManagers/appAccountManager';
import {NetworkerFactory} from '@appManagers/networkerFactory';
import MTProtoMessagePort from '@lib/mainWorker/mainMessagePort';
import {readApiCredentials} from '@lib/scamGram/apiCredentials';
import {loadRuntimeApiCredentials, usePersonalApiCredentials} from '@lib/scamGram/runtimeApiCredentials';

vi.mock('@lib/scamGram/apiCredentials', () => ({readApiCredentials: vi.fn()}));
vi.mock('@environment/utils', () => ({getEnvironment: () => ({USER_AGENT: 'fixture'})}));

const worker = vi.hoisted(() => ({
  setAccountState: vi.fn(),
  setSharedSettings: vi.fn(),
  resetConnection: vi.fn(),
  pushToState: vi.fn()
}));
vi.mock('@appManagers/appManagersManager', () => ({default: {
  start: () => {},
  stateManagersByAccount: {1: {pushToState: worker.pushToState}},
  setAccountState: worker.setAccountState,
  setSharedSettings: worker.setSharedSettings,
  forEachMadeAccount: vi.fn((visit) => visit({networkerFactory: {unsetConnectionInited: worker.resetConnection}}))
}}));
vi.mock('@lib/mainWorker/useAutoLock', () => ({useAutoLock: () => ({})}));

const configDescriptors = {
  id: Object.getOwnPropertyDescriptor(App, 'id')!,
  hash: Object.getOwnPropertyDescriptor(App, 'hash')!
};
afterEach(() => { Object.defineProperties(App, configDescriptors); });

describe('ScamGram personal API credentials in the MTProto runtime', () => {
  it('preserves upstream configuration until ScamGram starts, then rejects an unconfigured device', async() => {
    expect(configDescriptors.hash.get).toBeUndefined();
    expect(configDescriptors.id.get).toBeUndefined();
    usePersonalApiCredentials();
    vi.mocked(readApiCredentials).mockResolvedValue(undefined);
    await expect(loadRuntimeApiCredentials()).rejects.toThrow('Set up your Telegram API credentials');
    expect(() => App.id).toThrow('Set up your Telegram API credentials');
    expect(() => App.hash).toThrow('Set up your Telegram API credentials');
  });

  it('uses the stored pair for every authentication path and initializes connections with the corrected ID', async() => {
    const initial = {id: 45001, hash: 'a'.repeat(32)};
    const corrected = {id: 45002, hash: 'b'.repeat(32)};
    usePersonalApiCredentials();
    vi.mocked(readApiCredentials).mockClear().mockResolvedValueOnce(initial);
    await Promise.all([1, 2, 3, 4].map(() => loadRuntimeApiCredentials()));
    expect(readApiCredentials).toHaveBeenCalledTimes(1);
    usePersonalApiCredentials(); // The noWorker entry shares the already configured window.
    expect(App.hash).toBe(initial.hash);

    const getConnection = new NetworkerFactory()['getCommonOptions']().getInitConnectionParams;
    expect(getConnection().id).toBe(initial.id);
    vi.mocked(readApiCredentials).mockResolvedValue(corrected);
    expect(await loadRuntimeApiCredentials()).toBe(true);
    expect(getConnection().id).toBe(corrected.id);
    expect(await loadRuntimeApiCredentials()).toBe(false);

    const invokeApi = vi.fn().mockResolvedValue({});
    const receiver = {apiManager: {invokeApi, setBaseDcId: vi.fn()}};
    for(const login of [
      () => AppAccountManager.prototype.sendCode.call(receiver, '10000000000'),
      () => AppAccountManager.prototype.exportLoginToken.call(receiver, []),
      () => AppAccountManager.prototype.initPasskeyLogin.call(receiver),
      () => AppAccountManager.prototype.importWebTokenAuthorization.call(receiver, 'fixture', 2)
    ]) {
      await login();
      expect(invokeApi.mock.lastCall?.[1]).toMatchObject({api_id: corrected.id, api_hash: corrected.hash});
    }
    vi.mocked(readApiCredentials).mockResolvedValue(undefined);
    await expect(loadRuntimeApiCredentials()).rejects.toThrow('Set up your Telegram API credentials');
    expect(getConnection).toThrow('Set up your Telegram API credentials');
  });

  it('holds the worker’s account state until credentials arrive and reinitializes existing connections after a correction', async() => {
    vi.mocked(readApiCredentials).mockResolvedValue(undefined);
    await import('@lib/mainWorker/index.worker');
    const port = MTProtoMessagePort.getNonMasterInstance();
    const settingsChange = {keys: ['theme']};
    const deliverState = () => Promise.all(port.dispatchResultableEvent('state', {
      accountNumber: 1,
      state: STATE_INIT,
      common: COMMON_STATE_INIT,
      settingsChange,
      resetStorages: new Map(),
      pushedKeys: new Set(),
      newVersion: undefined,
      oldVersion: undefined,
      userId: undefined
    }));
    await expect(deliverState()).rejects.toThrow('Set up your Telegram API credentials');
    expect(() => App.hash).toThrow();
    expect(worker.setAccountState).not.toHaveBeenCalled();
    expect(worker.setSharedSettings).not.toHaveBeenCalled();

    vi.mocked(readApiCredentials).mockResolvedValue({id: 45003, hash: 'c'.repeat(32)});
    await deliverState();
    expect(worker.setSharedSettings).toHaveBeenCalledWith(COMMON_STATE_INIT, settingsChange);
    expect(worker.setAccountState).toHaveBeenCalledOnce();
    await worker.setAccountState.mock.lastCall![2].callback();
    expect(worker.pushToState).toHaveBeenCalledWith('scamGramOverwatch', STATE_INIT.scamGramOverwatch, true, true);
    expect(worker.resetConnection).not.toHaveBeenCalled();

    vi.mocked(readApiCredentials).mockResolvedValue({id: 45004, hash: 'd'.repeat(32)});
    await deliverState();
    expect(App.id).toBe(45004);
    expect(worker.resetConnection).toHaveBeenCalledOnce();
  });
});

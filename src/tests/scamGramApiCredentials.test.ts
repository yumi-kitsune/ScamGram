import {IDBFactory} from 'fake-indexeddb';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {parseApiHash, parseApiId, readApiCredentials, saveApiCredentials} from '@lib/scamGram/apiCredentials';

const hash = 'a1'.repeat(16);

describe('personal Telegram API credentials', () => {
  beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()); });
  afterEach(() => vi.unstubAllGlobals());

  it('accepts decimal Telegram IDs and 32 hexadecimal characters, including pasted whitespace', () => {
    expect(parseApiId(' 12345\n')).toBe(12345);
    expect(parseApiId(0x7fffffff)).toBe(0x7fffffff);
    for(const id of [0, -1, 1.2, 2 ** 31, '1e3', '0x10', '', undefined]) {
      expect(parseApiId(id)).toBeUndefined();
    }
    expect(parseApiHash(' ' + hash.toUpperCase() + '\n')).toBe(hash);
    for(const value of [hash.slice(1), hash + 'a', 'z'.repeat(32), 123]) {
      expect(parseApiHash(value)).toBeUndefined();
    }
  });

  it('starts empty and commits the pair together before another reader can use it', async() => {
    expect(await readApiCredentials()).toBeUndefined();
    await saveApiCredentials('12345', hash);
    expect(await readApiCredentials()).toEqual({id: 12345, hash});
    await expect(saveApiCredentials('12346', 'bad')).rejects.toThrow();
    expect(await readApiCredentials()).toEqual({id: 12345, hash});
    const replacement = 'b2'.repeat(16);
    await saveApiCredentials('12346', replacement);
    expect(await readApiCredentials()).toEqual({id: 12346, hash: replacement});
  });
});

// @vitest-environment ./src/tests/domEnv.ts
import {IDBFactory} from 'fake-indexeddb';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {checkSyncNotice} from '@components/scamGram/syncNotice';

const notice = () => document.querySelector<HTMLElement>('.scamgram-sync-notice');
const reply = (paused: unknown) => ({ok: true, json: async() => ({paused})});

describe('the upstream update notice', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
  });
  afterEach(() => {
    notice()?.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows a dismissible notice in just one simultaneous opening and waits a full week before showing it again', async() => {
    const fetchStatus = vi.fn().mockResolvedValue(reply(true));
    vi.stubGlobal('fetch', fetchStatus);
    const start = 1720000000000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    await Promise.all([checkSyncNotice(), checkSyncNotice()]);
    expect(document.querySelectorAll('.scamgram-sync-notice')).toHaveLength(1);
    expect(notice()?.textContent).toContain('may be out of date');
    expect(fetchStatus).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/yumi-kitsune/ScamGram/scamgram-sync-status/status.json',
      expect.objectContaining({credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'})
    );
    notice()!.querySelector('button')!.click();
    expect(notice()).toBeNull();
    clock.mockReturnValue(start + 7 * 86400000 - 1);
    await checkSyncNotice();
    expect(notice()).toBeNull();
    clock.mockReturnValue(start + 7 * 86400000);
    await checkSyncNotice();
    expect(notice()).not.toBeNull();
  });

  it('ignores healthy, malformed and unreachable status without consuming the first notice', async() => {
    const fetchStatus = vi.fn()
    .mockResolvedValueOnce(reply(false))
    .mockResolvedValueOnce(reply('true'))
    .mockResolvedValueOnce({ok: false})
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(reply(true));
    vi.stubGlobal('fetch', fetchStatus);
    for(let i = 0; i < 4; i++) {
      await checkSyncNotice();
      expect(notice()).toBeNull();
    }
    await checkSyncNotice();
    expect(notice()).not.toBeNull();
  });

  it('keeps the client usable when storage is disabled', async() => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(true)));
    await checkSyncNotice();
    expect(notice()).toBeNull();
  });
});

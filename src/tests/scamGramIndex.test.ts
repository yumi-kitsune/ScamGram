// @vitest-environment ./src/tests/domEnv.ts
import {parseScamFeed, SCAM_FEED_URL} from '@lib/scamGram/feed';

const first = '5191234567';
const second = '6191234567';
const HOUR = 60 * 60_000;
function feed(data: Record<string, unknown>, generatedAt = 1234) {
  return {generated_at: generatedAt, count: Object.keys(data).length, data};
}

describe('ScamGram listing index', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps every valid topic, including deleted rows, and drops personal information', () => {
    expect(parseScamFeed(feed({
      [first]: {topic_id: 87, message_id: 88, full_name: 'Example', deleted: true},
      [second]: {topic_id: 123, deleted: false},
      '-12': {topic_id: 9},
      '9007199254740993': {topic_id: 5},
      '9': {topic_id: 0},
      '8': {topic_id: 'https://example.com'},
      '7': {topic_id: 2147483648}
    }))).toEqual(feed({[first]: {topic_id: 87}, [second]: {topic_id: 123}}));
    expect(() => parseScamFeed({generated_at: 1234, count: 8, data: {}})).toThrow();
  });

  it('fetches on startup and updates listings once each hour while open', async() => {
    const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json(feed({[first]: {topic_id: 87}, [second]: {topic_id: 123}})))
    .mockResolvedValueOnce(Response.json(feed({[second]: {topic_id: 124}}, 1235)))
    .mockResolvedValueOnce(Response.json(feed({}, 1236)));
    vi.stubGlobal('fetch', fetcher);
    const index = await import('@lib/scamGram/index');
    const listener = vi.fn();
    const unsubscribe = index.subscribeScamIndex(listener);
    const stop = index.startScamIndex();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await index.loadScamIndex();
    expect(fetcher).toHaveBeenCalledWith(SCAM_FEED_URL, expect.objectContaining({credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'}));
    expect(index.getScamTopicId(+first)).toBe(87);
    expect(index.isScamIndexLive()).toBe(true);
    await vi.advanceTimersByTimeAsync(HOUR - 1);
    await index.loadScamIndex();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(index.isListedScammer(first)).toBe(false);
    expect(index.getScamTopicId(second)).toBe(124);
    expect(listener).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(index.isListedScammer(second)).toBe(false);
    stop();
    unsubscribe();
  });

  it('catches up once when a sleeping tab becomes visible', async() => {
    const fetcher = vi.fn().mockImplementation(async() => Response.json(feed({[first]: {topic_id: 4}})));
    vi.stubGlobal('fetch', fetcher);
    const index = await import('@lib/scamGram/index');
    const stop = index.startScamIndex();
    await index.loadScamIndex();
    // Move the wall clock without firing timers, as when a browser suspends a tab.
    vi.setSystemTime(Date.now() + 2 * HOUR);
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fetcher).toHaveBeenCalledTimes(2);
    await index.loadScamIndex();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fetcher).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(HOUR);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('recovers from an initial failure by retrying the same feed', async() => {
    const fetcher = vi.fn()
    .mockRejectedValueOnce(new TypeError('Network error'))
    .mockResolvedValueOnce(Response.json(feed({[first]: {topic_id: 4}})));
    vi.stubGlobal('fetch', fetcher);
    const index = await import('@lib/scamGram/index');
    await index.loadScamIndex();
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([SCAM_FEED_URL]);
    expect(index.getScamTopicId(first)).toBeUndefined();
    expect(index.isScamIndexLive()).toBe(false);
    vi.advanceTimersByTime(60_000);
    await index.loadScamIndex();
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([SCAM_FEED_URL, SCAM_FEED_URL]);
    expect(index.getScamTopicId(first)).toBe(4);
    expect(index.isScamIndexLive()).toBe(true);
  });

  it('keeps warnings after a failed refresh and expires automatic actions one hour after success', async() => {
    const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json(feed({[first]: {topic_id: 4}})))
    .mockResolvedValueOnce(new Response(null, {status: 503}));
    vi.stubGlobal('fetch', fetcher);
    const index = await import('@lib/scamGram/index');
    await index.loadScamIndex();
    vi.advanceTimersByTime(HOUR - 1);
    expect(index.isScamIndexLive()).toBe(true);
    vi.advanceTimersByTime(1);
    await index.loadScamIndex();
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([SCAM_FEED_URL, SCAM_FEED_URL]);
    expect(index.getScamTopicId(first)).toBe(4);
    expect(index.isScamIndexLive()).toBe(false);
  });
});

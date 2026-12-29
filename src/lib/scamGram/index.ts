import {parseScamFeed, SCAM_FEED_URL} from './feed';

export const SCAM_TRACKING_USERNAME = 'scamtrackinglist';
const REFRESH_MS = 60 * 60_000;
const MAX_REPORT_AGE_MS = 60 * 60_000;
const listeners = new Set<() => void>();
let listings: ReturnType<typeof parseScamFeed>;
let checkedAt = 0;
let nextHourlyCheck = 0;
let retryAt: number | undefined;
let pending: Promise<void> | undefined;

export function getScamTopicId(userId: number | string): number | undefined {
  return listings?.data[userId]?.topic_id;
}

export function getScamTopicUrl(topicId: number) {
  return `https://t.me/${SCAM_TRACKING_USERNAME}/${topicId}`;
}

export function isListedScammer(userId: number | string) {
  return getScamTopicId(userId) !== undefined;
}

export function isScamIndexLive() {
  return checkedAt > 0 && Date.now() - checkedAt < MAX_REPORT_AGE_MS;
}

export function subscribeScamIndex(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function readFeed() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(SCAM_FEED_URL, {
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: controller.signal
    });
    if(!response.ok) throw new Error('@ScamTracking feed unavailable');
    return parseScamFeed(await response.json());
  } finally {
    clearTimeout(timeout);
  }
}

async function refresh() {
  const feed = await readFeed();
  if(listings && feed.generated_at < listings.generated_at) return;
  const changed = !listings || listings.count !== feed.count ||
    Object.keys(feed.data).some((id) => getScamTopicId(id) !== feed.data[id].topic_id);
  listings = feed;
  checkedAt = Date.now();
  if(changed) listeners.forEach((listener) => listener());
}

export function loadScamIndex(): Promise<void> {
  if(pending) return pending;
  if(Date.now() < (retryAt ?? nextHourlyCheck)) return Promise.resolve();
  nextHourlyCheck = Date.now() + REFRESH_MS;
  retryAt = undefined;
  return pending = refresh().catch(() => {
    retryAt = Date.now() + 60_000;
  }).finally(() => { pending = undefined; });
}

export function startScamIndex() {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const poll = async() => {
    await loadScamIndex();
    if(!stopped) timer = setTimeout(poll, Math.max(0, nextHourlyCheck - Date.now()));
  };
  const onVisible = () => {
    if(!document.hidden && Date.now() >= nextHourlyCheck) void loadScamIndex();
  };
  document.addEventListener('visibilitychange', onVisible);
  void poll();

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
  if(import.meta.hot) import.meta.hot.dispose(stop);
  return stop;
}

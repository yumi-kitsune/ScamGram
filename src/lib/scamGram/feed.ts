export const SCAM_FEED_URL = 'https://countersign.chat/api/scammer_ids_v2.json';

type Listings = Record<string, {topic_id: number}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// The client only needs numeric IDs. Never copy names, report text or links from the feed.
export function parseScamFeed(feed: unknown) {
  if(!isRecord(feed) || !isRecord(feed.data) ||
    typeof feed.generated_at !== 'number' || !Number.isSafeInteger(feed.generated_at) || feed.generated_at <= 0) {
    throw new Error('Invalid @ScamTracking feed');
  }

  const entries = Object.entries(feed.data);
  if(feed.count !== entries.length) throw new Error('Incomplete @ScamTracking feed');
  const data: Listings = Object.create(null);
  for(const [id, entry] of entries) {
    if(!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(+id) || !isRecord(entry)) continue;
    const topic = entry.topic_id;
    if(typeof topic === 'number' && Number.isInteger(topic) && topic > 0 && topic <= 0x7fffffff) {
      data[id] = {topic_id: topic};
    }
  }
  const count = Object.keys(data).length;
  if(entries.length && !count) throw new Error('No valid @ScamTracking topics');
  return {generated_at: feed.generated_at, count, data};
}

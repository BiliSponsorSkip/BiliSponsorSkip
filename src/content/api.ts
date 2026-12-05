/**
 * Danmaku acquisition from bilibili.
 *
 * Strategy (verified live): the unsigned protobuf endpoint
 *   https://api.bilibili.com/x/v2/dm/web/seg.so?type=1&oid=<cid>&pid=<aid>&segment_index=<n>
 * returns the full archive in 6-minute (360s) segments, and works from the page
 * context with credentials (the same path the native player uses). No WBI
 * signing is required for this path.
 */

import { CONFIG } from '../config';
import { decodeDanmakuSeg, decodeViewTotal } from './proto';
import type { RawDanmaku } from '../types';

const API_BASE = 'https://api.bilibili.com';

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Determine how many 6-min segments a video has. */
export async function fetchSegmentCount(
  cid: number,
  aid: number | undefined,
  duration: number,
): Promise<number> {
  try {
    const url =
      `${API_BASE}/x/v2/dm/web/view?type=1&oid=${cid}` +
      (aid ? `&pid=${aid}` : '');
    const res = await fetch(url, { credentials: 'include' });
    if (res.ok) {
      const buf = await res.arrayBuffer();
      const total = decodeViewTotal(buf);
      if (total > 0 && total < 1000) return total;
    }
  } catch {
    /* fall through to duration estimate */
  }
  const d = duration > 0 ? duration : 360;
  return Math.max(1, Math.ceil((d + 1) / 360));
}

async function fetchSegmentWithRetry(
  cid: number,
  aid: number | undefined,
  index: number,
  attempt = 0,
): Promise<RawDanmaku[]> {
  const url =
    `${API_BASE}/x/v2/dm/web/seg.so?type=1&oid=${cid}` +
    (aid ? `&pid=${aid}` : '') +
    `&segment_index=${index}`;
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return [];
    return decodeDanmakuSeg(buf);
  } catch (err) {
    if (attempt < 2) {
      await delay(400 * (attempt + 1));
      return fetchSegmentWithRetry(cid, aid, index, attempt + 1);
    }
    console.warn('[BiliSponsorSkip] segment fetch failed', index, err);
    return [];
  }
}

/** Fetch the complete danmaku list for a video. */
export async function fetchAllDanmaku(
  cid: number,
  aid: number | undefined,
  duration: number,
): Promise<RawDanmaku[]> {
  const count = await fetchSegmentCount(cid, aid, duration);
  const totalSegments = Math.min(count, CONFIG.maxSegments);

  const byId = new Map<string, RawDanmaku>();
  let next = 1;

  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i > totalSegments) return;
      const seg = await fetchSegmentWithRetry(cid, aid, i);
      for (const d of seg) {
        const key = d.id ?? `${d.posMs}:${d.text}`;
        if (!byId.has(key)) byId.set(key, d);
      }
      await delay(120);
    }
  };

  const workers = Math.min(CONFIG.segmentConcurrency, totalSegments);
  await Promise.all(Array.from({ length: workers }, () => worker()));

  const arr = Array.from(byId.values());
  arr.sort((a, b) => a.posMs - b.posMs);
  return arr;
}

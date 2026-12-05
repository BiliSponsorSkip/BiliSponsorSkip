/**
 * Content-script entry point.
 *
 * Orchestrates the full pipeline for the current bilibili video:
 *   find <video> -> resolve ids -> (cached) fetch danmaku -> compute pairs
 *   -> render progress-bar ranges + pre-skip controller.
 * Survives SPA navigation via a light 1s poll + Navigation API / popstate hooks.
 */

import { CONFIG } from '../config';
import { findVideo, resolveIds } from './player';
import { fetchAllDanmaku } from './api';
import { computePairs } from '../algorithm/cluster';
import { ProgressBarOverlay } from './ui/progressBar';
import { SkipController } from './ui/skipPrompt';
import type { Danmaku, Pair } from '../types';

interface CacheEntry {
  ts: number;
  danmaku: Danmaku[];
}

let curVideo: HTMLVideoElement | null = null;
let curKey = '';

let data: Danmaku[] = [];
let loadedKey = '';
let loadedDur = -1;

let pairs: Pair[] = [];
let pairsKey = '';
let pairsDur = -1;

let progress: ProgressBarOverlay | null = null;
let skip: SkipController | null = null;
let busy = false;

let lastHref = location.href;

function isLive(): boolean {
  return location.hostname === 'live.bilibili.com';
}

function pickDuration(video: HTMLVideoElement, idsDur?: number): number {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  return idsDur && idsDur > 0 ? idsDur : 0;
}

function fmtClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Log the danmaku that decided each pair, so false positives can be troubleshot. */
function logPairDecisions(key: string, list: Pair[]): void {
  console.info(`[BiliSponsorSkip] ${list.length} 空降配对 @ ${key}`);
  list.forEach((p, i) => {
    const autoSkip = p.memberCount > CONFIG.autoSkipMemberThreshold;
    const title =
      `#${i + 1} 空降 ${fmtClock(p.from)} → ${fmtClock(p.to)}` +
      ` (from ${p.from}s → to ${p.to}s，成员 ${p.memberCount}，` +
      `${autoSkip ? '自动跳过' : '仅手动'}` +
      `${p.viaWelcome ? '，含"欢迎回来"锚点' : ''})`;
    if (typeof console.groupCollapsed === 'function') {
      console.groupCollapsed(`[BiliSponsorSkip] ${title}`);
      logPairMembers(p);
      console.groupEnd();
    } else {
      console.log(`[BiliSponsorSkip] ${title}`);
      logPairMembers(p);
    }
  });
}

function logPairMembers(p: Pair): void {
  console.log('  锚点 cluster1（确认该时间点）:');
  for (const e of p.evidence.anchor) {
    console.log(
      `    [${e.pos}s] ${JSON.stringify(e.text)}` +
        (e.welcome ? '  ← "欢迎回来"锚点（以自身位置为准）' : `  → 命中 ${e.matched}s`),
    );
  }
  console.log('  预告 cluster2（更早提到该时间点）:');
  for (const e of p.evidence.cluster2) {
    console.log(`    [${e.pos}s] ${JSON.stringify(e.text)}  → 命中 ${e.matched}s`);
  }
}

function teardown(): void {
  progress?.destroy();
  progress = null;
  skip?.destroy();
  skip = null;
  curVideo = null;
  curKey = '';
  data = [];
  loadedKey = '';
  loadedDur = -1;
  pairs = [];
  pairsKey = '';
  pairsDur = -1;
}

async function getCached(key: string): Promise<Danmaku[] | null> {
  try {
    const res = await new Promise<Record<string, CacheEntry>>((resolve) =>
      chrome.storage.local.get(key, (items) => resolve(items as Record<string, CacheEntry>)),
    );
    const entry = res?.[key];
    if (entry && Date.now() - entry.ts < CONFIG.cacheTtlMs && Array.isArray(entry.danmaku)) {
      return entry.danmaku;
    }
  } catch {
    /* ignore cache errors */
  }
  return null;
}

async function setCached(key: string, danmaku: Danmaku[]): Promise<void> {
  try {
    const entry: CacheEntry = { ts: Date.now(), danmaku };
    await new Promise<void>((resolve) =>
      chrome.storage.local.set({ [key]: entry }, () => resolve()),
    );
  } catch {
    /* ignore cache errors */
  }
}

async function runForVideo(): Promise<void> {
  if (isLive()) return;

  const video = findVideo();
  if (!video) {
    if (curVideo) teardown();
    return;
  }
  if (busy) return;
  busy = true;

  try {
    const ids = await resolveIds();
    if (!ids?.cid) return;

    const key = `${ids.bvid ?? 'av' + ids.aid}+${ids.cid}`;
    const dur = pickDuration(video, ids.duration);

    const changed = video !== curVideo || key !== curKey;
    if (changed) {
      progress?.destroy();
      progress = null;
      skip?.destroy();
      skip = null;
      curVideo = video;
      curKey = key;
      progress = new ProgressBarOverlay(video);
      progress.start();
      skip = new SkipController(video, CONFIG.skipLeadSeconds);
      skip.start();
      if (loadedKey !== key) {
        data = [];
        loadedKey = '';
        loadedDur = -1;
        pairs = [];
        pairsKey = '';
        pairsDur = -1;
      }
    }

    // Load danmaku (cache-first) when the video key changes, or when the first
    // load happened before duration was known and it is now available.
    if (loadedKey !== key || (loadedDur === 0 && dur > 0)) {
      let d = await getCached(key);
      if (!d) {
        const raw = await fetchAllDanmaku(ids.cid, ids.aid, dur);
        d = raw.map((r): Danmaku => ({ text: r.text, pos: r.posMs / 1000 }));
        if (d.length) void setCached(key, d);
      }
      if (curKey !== key || curVideo !== video) return; // changed while loading
      data = d;
      loadedKey = key;
      loadedDur = dur;
    }

    // (Re)compute pairs when the video key or duration changed.
    if (pairsKey !== key || pairsDur !== dur) {
      pairs = computePairs(data, {
        tolerance: CONFIG.tolerance,
        welcomeText: CONFIG.welcomeText,
        excludeBareNumber: CONFIG.excludeBareNumber,
        maxTime: dur > 0 ? dur : undefined,
      });
      pairsKey = key;
      pairsDur = dur;
      progress?.setPairs(pairs);
      skip?.setPairs(pairs);
      logPairDecisions(key, pairs);
    }
  } catch (err) {
    console.warn('[BiliSponsorSkip] runForVideo error', err);
  } finally {
    busy = false;
  }
}

function bootstrap(): void {
  if (isLive()) return;
  void runForVideo();
  window.setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      teardown();
    }
    void runForVideo();
  }, 1000);

  if ('navigation' in window) {
    try {
      (window as unknown as { navigation: EventTarget }).navigation.addEventListener(
        'navigate',
        () => {
          lastHref = location.href;
          teardown();
          window.setTimeout(() => void runForVideo(), 300);
        },
      );
    } catch {
      /* ignore */
    }
  }
  window.addEventListener('popstate', () => {
    lastHref = location.href;
    teardown();
    window.setTimeout(() => void runForVideo(), 300);
  });
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  bootstrap();
} else {
  window.addEventListener('DOMContentLoaded', bootstrap, { once: true });
}

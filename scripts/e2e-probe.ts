/**
 * Dev-only end-to-end probe. NOT part of the extension.
 * Runs the real fetchAllDanmaku -> decode -> computePairs pipeline against live
 * bilibili videos to sanity check the data layer and clustering on real data.
 *
 * Run:  npx esbuild scripts/e2e-probe.ts --bundle --platform=node --format=esm --outfile=dist/e2e-probe.mjs && node dist/e2e-probe.mjs
 */

import { fetchAllDanmaku } from '../src/content/api';
import { computePairs } from '../src/algorithm/cluster';
import type { Danmaku } from '../src/types';

const realFetch = globalThis.fetch;
(globalThis as unknown as { fetch: typeof fetch }).fetch = ((
  url: string,
  init: RequestInit = {},
) =>
  realFetch(url, {
    ...init,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
      Origin: 'https://www.bilibili.com',
      ...(init.headers ?? {}),
    },
  })) as typeof fetch;

interface PopularItem {
  bvid: string;
  cid: number;
  aid: number;
  duration: number;
  title: string;
}

async function main(): Promise<void> {
  const res = await fetch('https://api.bilibili.com/x/web-interface/popular?ps=4&pn=1');
  const json = (await res.json()) as { data: { list: PopularItem[] } };
  const list = json.data.list;

  let totalDanmaku = 0;
  let totalPairs = 0;

  for (const v of list) {
    const raw = await fetchAllDanmaku(v.cid, v.aid, v.duration);
    const dm: Danmaku[] = raw.map((r) => ({ text: r.text, pos: r.posMs / 1000 }));
    const pairs = computePairs(dm, {
      tolerance: 10,
      welcomeText: '欢迎回来',
      maxTime: v.duration,
    });
    totalDanmaku += dm.length;
    totalPairs += pairs.length;

    const welcomeCount = dm.filter((d) => d.text.trim() === '欢迎回来').length;
    console.log(
      `\n=== ${v.bvid} | ${v.title.slice(0, 34)} | dur=${v.duration}s | danmaku=${dm.length} | 欢迎回来=${welcomeCount} | pairs=${pairs.length}`,
    );
    console.log(
      '  sample:',
      dm
        .slice(0, 5)
        .map((d) => `[${d.pos.toFixed(1)}s] ${d.text}`)
        .join(' | '),
    );
    for (const p of pairs.slice(0, 6)) {
      console.log(
        `  PAIR  from ${p.from.toFixed(1)}s -> to ${p.to.toFixed(1)}s  (viaWelcome=${p.viaWelcome})`,
      );
      for (const e of p.evidence.anchor) {
        console.log(
          `     anchor   [${e.pos}s] "${e.text}"` +
            (e.welcome ? '  (欢迎回来锚点)' : `  -> ${e.matched}s`),
        );
      }
      for (const e of p.evidence.cluster2) {
        console.log(`     cluster2 [${e.pos}s] "${e.text}"  -> ${e.matched}s`);
      }
    }
  }

  console.log(
    `\nTOTAL: danmaku=${totalDanmaku}, pairs=${totalPairs} across ${list.length} videos`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

import { describe, it, expect } from 'vitest';
import { computePairs } from '../src/algorithm/cluster';
import type { Danmaku } from '../src/types';

const opts = { tolerance: 10, welcomeText: '欢迎回来' };

function dm(text: string, pos: number): Danmaku {
  return { text, pos };
}

describe('computePairs', () => {
  it('forms a pair from a self-match anchor and a pre-announcement (196 -> 240)', () => {
    const pairs = computePairs([dm('04:03', 240), dm('04:03', 196)], opts);
    expect(pairs).toHaveLength(1);
    expect(Math.round(pairs[0].from)).toBe(196);
    expect(Math.round(pairs[0].to)).toBe(240);
    expect(pairs[0].viaWelcome).toBe(false);
  });

  it('uses "欢迎回来" as a cluster-1 anchor at its own position (196 -> 243)', () => {
    const pairs = computePairs([dm('欢迎回来', 243), dm('04:03', 196)], opts);
    expect(pairs).toHaveLength(1);
    expect(Math.round(pairs[0].from)).toBe(196);
    expect(Math.round(pairs[0].to)).toBe(243);
    expect(pairs[0].viaWelcome).toBe(true);
  });

  it('treats "欢迎回来" as exact-match-after-trim, not substring', () => {
    // "欢迎回来啊" is NOT an anchor.
    expect(computePairs([dm('欢迎回来啊', 243), dm('04:03', 196)], opts)).toHaveLength(0);
    // exact after trimming whitespace IS an anchor.
    expect(computePairs([dm('  欢迎回来  ', 243), dm('04:03', 196)], opts)).toHaveLength(1);
  });

  it('rejects self-matches beyond the 10s tolerance (11s diff)', () => {
    // 04:03 = 243s; at pos 254 the gap is 11 > 10 -> no anchor -> no pair.
    const pairs = computePairs([dm('04:03', 254), dm('04:03', 196)], opts);
    expect(pairs).toHaveLength(0);
  });

  it('ignores spam numbers that never self-match', () => {
    const pairs = computePairs(
      [dm('666', 30), dm('233', 40), dm('哈哈哈哈', 50)],
      opts,
    );
    expect(pairs).toHaveLength(0);
  });

  it('supports multiple independent pairs in one video', () => {
    const pairs = computePairs(
      [
        // pair A: announce 03:16 -> anchor ~ 04:00 (04:03 mentioned at 240)
        dm('04:03', 240),
        dm('04:03', 196),
        // pair B: announce 08:10 -> anchor ~ 08:30 (08:30 mentioned at 510)
        dm('08:30', 510),
        dm('08:30', 490),
      ],
      opts,
    );
    // pair A: from ~196 -> ~240 ; pair B: from ~490 -> ~510
    expect(pairs.length).toBeGreaterThanOrEqual(2);
    const froms = pairs.map((p) => Math.round(p.from));
    expect(froms).toContain(196);
    expect(froms).toContain(490);
  });

  it('ignores bare-number content (numeric spam), keeps contextual numbers', () => {
    // Entirely-numeric danmaku are treated as spam -> excluded, so no anchor.
    expect(computePairs([dm('0123', 83), dm('0123', 40)], opts)).toHaveLength(0);
    // The same number embedded in text is kept.
    const ctx = computePairs([dm('跳转0123', 83), dm('跳转0123', 40)], opts);
    expect(ctx).toHaveLength(1);
    expect(Math.round(ctx[0].from)).toBe(40);
    expect(Math.round(ctx[0].to)).toBe(83);
  });

  it('records the deciding danmaku as evidence for each pair', () => {
    const pairs = computePairs([dm('04:03', 240), dm('跳转04:03', 196)], opts);
    expect(pairs).toHaveLength(1);
    const ev = pairs[0].evidence;
    // cluster-1 anchor danmaku
    expect(ev.anchor).toHaveLength(1);
    expect(ev.anchor[0]).toMatchObject({ text: '04:03', pos: 240, matched: 243 });
    expect(ev.anchor[0].welcome).toBeUndefined();
    // cluster-2 pre-announcement danmaku
    expect(ev.cluster2).toHaveLength(1);
    expect(ev.cluster2[0]).toMatchObject({ text: '跳转04:03', pos: 196, matched: 243 });
  });

  it('marks an exact "欢迎回来" anchor in evidence', () => {
    const pairs = computePairs([dm('欢迎回来', 243), dm('04:03', 196)], opts);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].evidence.anchor[0]).toMatchObject({
      text: '欢迎回来',
      pos: 243,
      welcome: true,
    });
  });

  it('keeps only the shortest-duration cluster-2 group per anchor', () => {
    // One anchor at ~240s; three separated pre-announcements at 0 / 100 / 196s
    // all mention 04:03. Only the closest (196s, shortest span) should remain.
    const pairs = computePairs(
      [dm('04:03', 240), dm('04:03', 0), dm('04:03', 100), dm('04:03', 196)],
      opts,
    );
    expect(pairs).toHaveLength(1);
    expect(Math.round(pairs[0].from)).toBe(196);
    expect(Math.round(pairs[0].to)).toBe(240);
  });

  it('uses the earliest anchor danmaku position as the cluster-1 coordinate', () => {
    // Two confirmations of 04:03 (243s) at 240 and 245 -> earliest = 240.
    const pairs = computePairs(
      [dm('04:03', 240), dm('04:03', 245), dm('04:03', 196)],
      opts,
    );
    expect(pairs).toHaveLength(1);
    expect(Math.round(pairs[0].to)).toBe(240);
    expect(Math.round(pairs[0].from)).toBe(196);
  });

  it('uses the latest cluster-2 danmaku position as the from coordinate', () => {
    // Single anchor 04:03 (243s) at 240; pre-announcements at 190 and 200.
    const pairs = computePairs(
      [dm('04:03', 240), dm('04:03', 190), dm('04:03', 200)],
      opts,
    );
    expect(pairs).toHaveLength(1);
    expect(Math.round(pairs[0].from)).toBe(200);
    expect(Math.round(pairs[0].to)).toBe(240);
  });

  it('combines earliest cluster-1 with latest cluster-2 coordinates', () => {
    const pairs = computePairs(
      [dm('04:03', 238), dm('04:03', 245), dm('04:03', 195), dm('04:03', 205)],
      opts,
    );
    expect(pairs).toHaveLength(1);
    expect(Math.round(pairs[0].to)).toBe(238);
    expect(Math.round(pairs[0].from)).toBe(205);
  });

  it('reports memberCount as cluster-1 + chosen cluster-2 member totals', () => {
    // 3 anchor confirmations of 04:03 (240/242/243) + 2 pre-announcements (195/197).
    const pairs = computePairs(
      [
        dm('04:03', 240),
        dm('04:03', 242),
        dm('04:03', 243),
        dm('04:03', 195),
        dm('04:03', 197),
      ],
      opts,
    );
    expect(pairs).toHaveLength(1);
    expect(pairs[0].memberCount).toBe(5);
  });

  it('reports a small memberCount for a sparse single/single pair', () => {
    const pairs = computePairs([dm('04:03', 240), dm('04:03', 196)], opts);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].memberCount).toBe(2);
  });
});

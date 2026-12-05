/**
 * Cluster analysis: turn a flat danmaku list into "skyjump" pairs.
 *
 * Definitions (tolerance = TOL, default 10s):
 *  - Cluster 1 (anchor): a danmaku that confirms a moment. It qualifies when
 *      (a) it mentions a timestamp t with |pos - t| <= TOL, OR
 *      (b) its trimmed text === welcomeText ("欢迎回来"); then its own position
 *          is taken as the identified timestamp.
 *    Nearby cluster-1 contributions merge into one anchor at a median position.
 *  - Cluster 2 (pre-announcement): a danmaku that mentions a timestamp t near an
 *    anchor (|t - anchor| <= TOL) but appears BEFORE the anchor
 *    (pos < anchor - TOL). Cluster-2 members are grouped by position; each group
 *    yields one jump source.
 *  - Pair = { from: cluster2 position, to: anchor position }.
 */

import { extractTimestamps, normalizeText } from './timestamp';
import type { Danmaku, Pair } from '../types';

export interface ClusterOptions {
  tolerance: number;
  welcomeText: string;
  /** If provided, timestamps beyond maxTime + tolerance are ignored. */
  maxTime?: number;
  /** Minimum cluster-1 contributions to accept an anchor (default 1). */
  minCluster1?: number;
  /** Minimum cluster-2 members to emit a pair (default 1). */
  minCluster2?: number;
  /**
   * Ignore danmaku whose entire trimmed content is just a number (numeric spam).
   * Default true: real timestamp danmaku usually carry context ("跳转0123").
   */
  excludeBareNumber?: boolean;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

interface Parsed {
  dm: Danmaku;
  cands: number[];
  welcome: boolean;
}

export function computePairs(danmaku: Danmaku[], opts: ClusterOptions): Pair[] {
  const tol = opts.tolerance;
  const welcomeText = opts.welcomeText;
  const minCluster1 = opts.minCluster1 ?? 1;
  const minCluster2 = opts.minCluster2 ?? 1;
  const excludeBareNumber = opts.excludeBareNumber ?? true;

  const inTime = (t: number): boolean =>
    opts.maxTime == null || t <= opts.maxTime + tol;

  // Pre-parse each danmaku once.
  const parsed: Parsed[] = danmaku.map((dm) => {
    const trimmed = dm.text.trim();
    if (trimmed === welcomeText) {
      return { dm, cands: [], welcome: true };
    }
    // Entirely-numeric content ("0123", "111", "2024") is mostly numeric spam,
    // not a time reference; skip it by default.
    if (excludeBareNumber && /^\d+$/.test(normalizeText(trimmed))) {
      return { dm, cands: [], welcome: false };
    }
    const cands = extractTimestamps(dm.text)
      .map((c) => c.seconds)
      .filter(inTime);
    return { dm, cands, welcome: false };
  });

  // --- Cluster 1: build contributions, then merge into anchors by position. ---
  interface Contribution {
    pos: number;
    member: Parsed;
  }
  const contributions: Contribution[] = [];
  for (const p of parsed) {
    if (p.welcome) {
      contributions.push({ pos: p.dm.pos, member: p });
      continue;
    }
    for (const t of p.cands) {
      if (Math.abs(p.dm.pos - t) <= tol) {
        contributions.push({ pos: p.dm.pos, member: p });
        break; // one contribution per danmaku is enough
      }
    }
  }

  contributions.sort((a, b) => a.pos - b.pos);
  const anchorGroups: { pos: number; members: Contribution[] }[] = [];
  for (const c of contributions) {
    const last = anchorGroups[anchorGroups.length - 1];
    if (last && Math.abs(c.pos - last.pos) <= tol) {
      last.members.push(c);
      last.pos = median(last.members.map((x) => x.pos));
    } else {
      anchorGroups.push({ pos: c.pos, members: [c] });
    }
  }

  // --- For each anchor, collect cluster-2 members and emit pairs. ---
  const pairs: Pair[] = [];
  for (const anchor of anchorGroups) {
    if (anchor.members.length < minCluster1) continue;
    const anchorPos = anchor.pos;
    const viaWelcome = anchor.members.some((x) => x.member.welcome);

    const cluster2: Parsed[] = [];
    for (const p of parsed) {
      if (p.welcome) continue;
      if (p.dm.pos >= anchorPos - tol) continue; // must appear before the anchor
      if (p.cands.some((t) => Math.abs(t - anchorPos) <= tol)) {
        cluster2.push(p);
      }
    }
    if (cluster2.length < minCluster2) continue;

    // Group cluster-2 members by their own position.
    cluster2.sort((a, b) => a.dm.pos - b.dm.pos);
    const groups: Parsed[][] = [];
    for (const p of cluster2) {
      const g = groups[groups.length - 1];
      if (g && Math.abs(p.dm.pos - g[g.length - 1].dm.pos) <= tol) {
        g.push(p);
      } else {
        groups.push([p]);
      }
    }

    for (const g of groups) {
      const from = median(g.map((x) => x.dm.pos));
      if (from >= anchorPos - tol) continue; // skip degenerate / non-forward
      pairs.push({
        from: round1(from),
        to: round1(anchorPos),
        anchorPos: round1(anchorPos),
        cluster2Positions: g.map((x) => round1(x.dm.pos)),
        viaWelcome,
      });
    }
  }

  // Dedupe near-identical pairs, then sort by `from`.
  const seen = new Set<string>();
  const result: Pair[] = [];
  for (const p of pairs) {
    const key = `${Math.round(p.from / 5)}-${Math.round(p.to / 5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(p);
  }
  result.sort((a, b) => a.from - b.from);
  return result;
}

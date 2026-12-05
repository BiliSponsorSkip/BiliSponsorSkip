/**
 * Cluster analysis: turn a flat danmaku list into "skyjump" pairs.
 *
 * Definitions (tolerance = TOL, default 10s):
 *  - Cluster 1 (anchor): a danmaku that confirms a moment. It qualifies when
 *      (a) it mentions a timestamp t with |pos - t| <= TOL, OR
 *      (b) its trimmed text === welcomeText ("欢迎回来"); then its own position
 *          is taken as the identified timestamp.
 *    Nearby cluster-1 contributions merge into one anchor; the anchor's
 *    coordinate is the EARLIEST position among its members (first confirmation).
 *  - Cluster 2 (pre-announcement): a danmaku that mentions a timestamp t near an
 *    anchor (|t - anchor| <= TOL) but appears BEFORE the anchor
 *    (pos < anchor - TOL). Cluster-2 members are grouped by position; a group's
 *    coordinate is the LATEST position among its members (last pre-announcement).
 *  - Pair = { from: cluster2 coordinate (latest), to: anchor coordinate (earliest) }.
 */

import { extractTimestamps, normalizeText } from './timestamp';
import type { Danmaku, Pair, PairMember } from '../types';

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

/** Smallest value (earliest appearance). Non-empty input guaranteed by caller. */
function earliestPos(values: number[]): number {
  return values.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY);
}

/** Largest value (latest appearance). Non-empty input guaranteed by caller. */
function latestPos(values: number[]): number {
  return values.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY);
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
    /** The timestamp used for the self-match (== pos for a welcome anchor). */
    matched: number;
    welcome: boolean;
  }
  const contributions: Contribution[] = [];
  for (const p of parsed) {
    if (p.welcome) {
      contributions.push({ pos: p.dm.pos, member: p, matched: p.dm.pos, welcome: true });
      continue;
    }
    // Use the closest self-matching candidate, so logs show the deciding value.
    let best: number | undefined;
    for (const t of p.cands) {
      if (Math.abs(p.dm.pos - t) <= tol) {
        if (best === undefined || Math.abs(p.dm.pos - t) < Math.abs(p.dm.pos - best)) best = t;
      }
    }
    if (best !== undefined) {
      contributions.push({ pos: p.dm.pos, member: p, matched: best, welcome: false });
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
    // Cluster-1 coordinate = earliest member position (first confirmation).
    const anchorPos = earliestPos(anchor.members.map((m) => m.pos));
    const viaWelcome = anchor.members.some((x) => x.member.welcome);

    interface C2Member {
      parsed: Parsed;
      /** The candidate closest to the anchor that this danmaku was matched on. */
      matched: number;
    }
    const cluster2: C2Member[] = [];
    for (const p of parsed) {
      if (p.welcome) continue;
      if (p.dm.pos >= anchorPos - tol) continue; // must appear before the anchor
      let best: number | undefined;
      for (const t of p.cands) {
        if (Math.abs(t - anchorPos) <= tol) {
          if (best === undefined || Math.abs(t - anchorPos) < Math.abs(best - anchorPos)) best = t;
        }
      }
      if (best !== undefined) cluster2.push({ parsed: p, matched: best });
    }
    if (cluster2.length < minCluster2) continue;

    // Group cluster-2 members by their own position.
    cluster2.sort((a, b) => a.parsed.dm.pos - b.parsed.dm.pos);
    const groups: C2Member[][] = [];
    for (const p of cluster2) {
      const g = groups[groups.length - 1];
      if (g && Math.abs(p.parsed.dm.pos - g[g.length - 1].parsed.dm.pos) <= tol) {
        g.push(p);
      } else {
        groups.push([p]);
      }
    }

    const anchorEvidence: PairMember[] = anchor.members.map((m) => ({
      text: m.member.dm.text,
      pos: round1(m.pos),
      matched: round1(m.matched),
      ...(m.welcome ? { welcome: true } : {}),
    }));

    // Several cluster-2 position groups can point at the same anchor. To avoid
    // redundant overlapping jumps (e.g. 0s→3:46 and 3:00→3:46 for one anchor),
    // keep only the group with the shortest duration — i.e. the closest
    // pre-announcement to the anchor.
    let chosen: C2Member[] | null = null;
    let chosenDuration = Number.POSITIVE_INFINITY;
    for (const g of groups) {
      // Cluster-2 coordinate = latest member position (last pre-announcement).
      const from = latestPos(g.map((x) => x.parsed.dm.pos));
      if (from >= anchorPos - tol) continue; // skip degenerate / non-forward
      const duration = anchorPos - from; // shorter = closer pre-announcement
      if (duration < chosenDuration) {
        chosen = g;
        chosenDuration = duration;
      }
    }
    if (!chosen) continue; // no valid (forward) cluster-2 group

    // Cluster-2 coordinate = latest member position (last pre-announcement).
    const from = latestPos(chosen.map((x) => x.parsed.dm.pos));
    const cluster2Evidence: PairMember[] = chosen.map((x) => ({
      text: x.parsed.dm.text,
      pos: round1(x.parsed.dm.pos),
      matched: round1(x.matched),
    }));
    pairs.push({
      from: round1(from),
      to: round1(anchorPos),
      anchorPos: round1(anchorPos),
      cluster2Positions: chosen.map((x) => round1(x.parsed.dm.pos)),
      viaWelcome,
      memberCount: anchor.members.length + chosen.length,
      evidence: { anchor: anchorEvidence, cluster2: cluster2Evidence },
    });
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

/** Shared types across the extension. */

/** A danmaku as returned by the API (position in milliseconds). */
export interface RawDanmaku {
  id?: string;
  text: string;
  posMs: number;
}

/** A danmaku normalised for the algorithm (position in seconds). */
export interface Danmaku {
  text: string;
  /** Video-timeline position where the danmaku appears, in seconds. */
  pos: number;
}

/** A single danmaku that took part in a pairing decision (for troubleshooting). */
export interface PairMember {
  /** The danmaku text (raw). */
  text: string;
  /** The danmaku's own timeline position, in seconds. */
  pos: number;
  /** The timestamp (seconds) this danmaku was interpreted as for the match. */
  matched: number;
  /** True only for a cluster-1 anchor formed by an exact "欢迎回来". */
  welcome?: boolean;
}

/**
 * A recognised "skyjump" pair.
 * `from` = cluster-2 position (where the pre-announcement danmaku appears).
 * `to`   = cluster-1 anchor position (the moment the crowd is pointing at).
 */
export interface Pair {
  from: number;
  to: number;
  /** The anchor position (== to, kept explicit for debugging). */
  anchorPos: number;
  /** Positions of cluster-2 members that formed this pair. */
  cluster2Positions: number[];
  /** Whether the anchor was (at least partly) established by a "欢迎回来" danmaku. */
  viaWelcome: boolean;
  /**
   * Total number of danmaku that formed this pair (cluster-1 anchor members +
   * the chosen cluster-2 group members). Used to gate auto-skip: only pairs
   * with enough corroborating danmaku auto-jump; sparse ones are manual-only.
   */
  memberCount: number;
  /**
   * The danmaku that justified this pair, so the decision can be logged and
   * troubleshot: `anchor` are the cluster-1 confirmations, `cluster2` are the
   * earlier pre-announcements grouped into this jump source.
   */
  evidence: {
    anchor: PairMember[];
    cluster2: PairMember[];
  };
}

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
}

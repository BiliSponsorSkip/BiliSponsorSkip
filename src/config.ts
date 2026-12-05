/**
 * Global runtime configuration for BiliSponsorSkip.
 * Keep tunables here so behaviour is easy to adjust.
 */
export const CONFIG = {
  /** Cross-cluster time tolerance in seconds (requirement: 10s). */
  tolerance: 10,
  /** A danmaku whose trimmed text === this is treated as a cluster-1 anchor at its own position. */
  welcomeText: '欢迎回来',
  /**
   * Treat a danmaku whose ENTIRE content is just a number (e.g. "0123", "111",
   * "2024") as numeric spam, not a time reference. Real timestamp danmaku
   * usually carry context ("跳转0123", "空降04:03"). Default on.
   */
  excludeBareNumber: true,
  /** Pre-skip countdown lead time (seconds) before the cluster-2 position. */
  skipLeadSeconds: 5,
  /**
   * Auto-skip confidence gate: a pair auto-jumps only when its total danmaku
   * (cluster-1 + cluster-2 members) is strictly GREATER than this value.
   * Sparse pairs (<= threshold) only show a prompt for manual skip.
   */
  autoSkipMemberThreshold: 8,
  /** How long the "undo" banner stays after an auto-jump (ms). */
  unskipGraceMs: 6000,
  /** Danmaku cache TTL (ms). */
  cacheTtlMs: 24 * 60 * 60 * 1000,
  /** Hard cap on number of 6-min segments to fetch. */
  maxSegments: 60,
  /** Parallel segment requests (keep modest to avoid -412 risk control). */
  segmentConcurrency: 4,
} as const;

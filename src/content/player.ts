/**
 * Player helpers: locate the bilibili <video>, resolve video identifiers, seek.
 */

export interface VideoIds {
  bvid?: string;
  aid?: number;
  cid?: number;
  /** Part duration in seconds, when known from page state (before metadata). */
  duration?: number;
}

/** Find the real bilibili player video element (exclude hover-preview clones). */
export function findVideo(): HTMLVideoElement | null {
  const list = Array.from(
    document.querySelectorAll<HTMLVideoElement>('#bilibili-player video'),
  );
  return (
    list.find(
      (v) =>
        !v.classList.contains('bpx-player-seamless-replacement') &&
        !v.closest('.v-recommend-inline-player'),
    ) ?? null
  );
}

function currentPageNumber(): number {
  const p = Number(new URL(location.href).searchParams.get('p') ?? '1');
  return Number.isFinite(p) && p > 0 ? p : 1;
}

/** Best-effort synchronous ID read from page globals / URL. */
export function getVideoIds(): VideoIds | null {
  const w = window as unknown as Window;

  // 1) The player object exposes the currently-playing part.
  try {
    const man = w.player?.getManifest?.();
    if (man && man.cid) {
      return { bvid: man.bvid, aid: man.aid, cid: man.cid };
    }
  } catch {
    /* ignore */
  }

  // 2) __INITIAL_STATE__ page data.
  try {
    const s = w.__INITIAL_STATE__;
    if (s) {
      let cid = s.cid;
      let duration: number | undefined;
      const page = currentPageNumber();
      const pages = s.videoData?.pages;
      if (pages && pages.length >= page) {
        cid = pages[page - 1]?.cid ?? cid;
        duration = pages[page - 1]?.duration;
      }
      if (cid) return { bvid: s.bvid, aid: s.aid, cid, duration };
    }
  } catch {
    /* ignore */
  }

  // 3) URL fallback (bvid only).
  const m = location.pathname.match(/\/video\/(BV[0-9A-Za-z]{10})/);
  if (m) return { bvid: m[1] };
  return null;
}

/** Resolve ids, fetching the view API if we only have a bvid. */
export async function resolveIds(): Promise<VideoIds | null> {
  const ids = getVideoIds();
  if (ids?.cid) return ids;
  if (!ids?.bvid) return ids;

  try {
    const res = await fetch(
      `https://api.bilibili.com/x/web-interface/view?bvid=${ids.bvid}`,
      { credentials: 'include' },
    );
    const json = await res.json();
    if (json?.code === 0 && json.data) {
      const page = currentPageNumber();
      const pages: Array<{ cid?: number; duration?: number }> = json.data.pages ?? [];
      const cid = pages[page - 1]?.cid ?? json.data.cid;
      const duration = pages[page - 1]?.duration;
      return { bvid: json.data.bvid, aid: json.data.aid, cid, duration };
    }
  } catch {
    /* ignore */
  }
  return ids;
}

/** Seek the video, clamping to a valid range. */
export function seekTo(video: HTMLVideoElement, time: number): void {
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : time;
  const t = Math.max(0, Math.min(time, dur));
  try {
    video.currentTime = t;
  } catch {
    /* ignore */
  }
}

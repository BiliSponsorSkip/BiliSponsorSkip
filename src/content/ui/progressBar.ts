/**
 * Renders recognised pair ranges on top of the bilibili progress bar.
 *
 * Pattern borrowed conceptually from BiliSponsorBlock's segment overlay:
 *  - absolute-positioned, pointer-events:none layer inside `.bpx-player-progress`
 *  - one child per range, positioned via left/width percentages
 *  - re-mounts when the player DOM is rebuilt (MutationObserver)
 *
 * The observer is rAF-throttled and the DOM is only rebuilt when the rendered
 * signature (duration + pair ranges) actually changes, since bilibili mutates
 * the player DOM very frequently.
 */

import type { Pair } from '../../types';

const COLORS = ['#00d400', '#ff9500', '#00a1d6', '#ff5c8a', '#a259ff', '#2ecc71', '#e67e22'];

function fmt(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class ProgressBarOverlay {
  private video: HTMLVideoElement;
  private pairs: Pair[] = [];
  private overlay: HTMLDivElement | null = null;
  private host: HTMLElement | null = null;
  private observer: MutationObserver | null = null;
  private lastSig = '';
  private scheduled = false;
  private readonly onLayoutChange = (): void => this.scheduleEnsure();

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  start(): void {
    this.observer = new MutationObserver(() => this.scheduleEnsure());
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    window.addEventListener('resize', this.onLayoutChange);
    this.video.addEventListener('durationchange', this.onLayoutChange);
    this.video.addEventListener('loadedmetadata', this.onLayoutChange);
    this.ensureMounted();
  }

  setPairs(pairs: Pair[]): void {
    this.pairs = pairs;
    this.lastSig = '';
    this.ensureMounted();
  }

  /** Coalesce bursts of DOM mutations into one check per animation frame. */
  private scheduleEnsure(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      this.ensureMounted();
    });
  }

  private duration(): number {
    return Number.isFinite(this.video.duration) && this.video.duration > 0
      ? this.video.duration
      : 0;
  }

  private signature(dur: number): string {
    return `${dur}|${this.pairs.map((p) => `${p.from.toFixed(1)}-${p.to.toFixed(1)}`).join(',')}`;
  }

  private findHost(): HTMLElement | null {
    const container = this.video.closest('.bpx-player-container') as HTMLElement | null;
    if (container) {
      const h =
        container.querySelector<HTMLElement>('.bpx-player-progress') ||
        container.querySelector<HTMLElement>('.bpx-player-progress-wrap');
      if (h) return h;
    }
    return document.querySelector<HTMLElement>('.bpx-player-progress');
  }

  private ensureMounted(): void {
    const host = this.findHost();
    if (!host) {
      this.overlay?.remove();
      this.overlay = null;
      this.host = null;
      this.lastSig = '';
      return;
    }

    let created = false;
    if (this.host !== host || !this.overlay || !this.overlay.isConnected) {
      this.host = host;
      this.overlay?.remove();
      const ov = document.createElement('div');
      ov.className = 'bss-overlay';
      host.appendChild(ov);
      this.overlay = ov;
      created = true;
    }

    const dur = this.duration();
    const sig = this.signature(dur);
    if (created || sig !== this.lastSig) {
      this.lastSig = sig;
      this.render(dur);
    }
  }

  private render(dur: number): void {
    const ov = this.overlay;
    if (!ov) return;
    ov.textContent = '';
    if (!dur) return;

    this.pairs.forEach((p, i) => {
      const from = Math.max(0, Math.min(p.from, dur));
      const to = Math.max(0, Math.min(p.to, dur));
      if (to <= from) return;
      const el = document.createElement('div');
      el.className = 'bss-overlay-range';
      el.style.left = `${(from / dur) * 100}%`;
      el.style.width = `${((to - from) / dur) * 100}%`;
      el.style.background = COLORS[i % COLORS.length];
      el.title = `空降 ${fmt(from)} → ${fmt(to)}`;
      ov.appendChild(el);
    });
  }

  destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    window.removeEventListener('resize', this.onLayoutChange);
    this.video.removeEventListener('durationchange', this.onLayoutChange);
    this.video.removeEventListener('loadedmetadata', this.onLayoutChange);
    this.overlay?.remove();
    this.overlay = null;
    this.host = null;
    this.lastSig = '';
    this.pairs = [];
  }
}

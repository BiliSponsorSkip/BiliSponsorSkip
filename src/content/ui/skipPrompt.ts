/**
 * Pre-skip prompt + countdown auto-jump, with a "不跳过本次" (skip-this-once)
 * option and an undo banner after an automatic jump.
 *
 * Behaviour (per the approved plan):
 *  - When playback reaches [from - lead, from) of a pair, show a toast with a
 *    countdown tied to video time; at `from` it auto-seeks to `to`.
 *  - "立即跳过" seeks immediately; "不跳过本次" dismisses that pair for the
 *    session (no auto-jump) and closes the toast.
 *  - After an auto-jump, an "撤销，回到原处" banner appears briefly.
 */

import { CONFIG } from '../../config';
import type { Pair } from '../../types';

function fmt(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class SkipController {
  private video: HTMLVideoElement;
  private pairs: Pair[] = [];
  private dismissed = new Set<number>();
  private done = new Set<number>();
  private activeIndex = -1;
  private timer: number | null = null;
  private toast: HTMLDivElement | null = null;
  private unskip: { el: HTMLDivElement; timeout: number } | null = null;
  private readonly lead: number;

  constructor(video: HTMLVideoElement, leadSeconds: number = CONFIG.skipLeadSeconds) {
    this.video = video;
    this.lead = leadSeconds;
  }

  start(): void {
    this.timer = window.setInterval(() => this.tick(), 120);
    this.video.addEventListener('seeked', this.onSeeked);
  }

  setPairs(pairs: Pair[]): void {
    this.pairs = pairs;
    this.dismissed.clear();
    this.done.clear();
    this.cancelActive();
    this.hideUnskip();
  }

  destroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.video.removeEventListener('seeked', this.onSeeked);
    this.cancelActive();
    this.hideUnskip();
  }

  /** Re-arm pairs the user has seeked back before (done, not explicitly dismissed). */
  private onSeeked = (): void => {
    const t = this.video.currentTime;
    for (const i of [...this.done]) {
      const p = this.pairs[i];
      if (t < p.from - this.lead) this.done.delete(i);
    }
  };

  private tick(): void {
    const t = this.video.currentTime;
    if (!Number.isFinite(t)) return;

    if (this.activeIndex >= 0) {
      const p = this.pairs[this.activeIndex];
      if (t > p.to + 0.5 || t < p.from - this.lead - 1) {
        this.cancelActive();
        return;
      }
      this.updateCountdown(p.from - t);
      if (t >= p.from - 0.05) this.doSkip();
      return;
    }

    for (let i = 0; i < this.pairs.length; i++) {
      if (this.dismissed.has(i) || this.done.has(i)) continue;
      const p = this.pairs[i];
      if (p.to <= t + 0.5) {
        this.done.add(i);
        continue;
      }
      if (t >= p.from - this.lead && t < p.from - 0.05) {
        this.startCountdown(i);
        return;
      }
    }
  }

  private startCountdown(i: number): void {
    this.activeIndex = i;
    const p = this.pairs[i];
    this.showToast(p, i);
    this.updateCountdown(p.from - this.video.currentTime);
  }

  private updateCountdown(remain: number): void {
    const el = this.toast?.querySelector('.bss-skip-count');
    if (el) el.textContent = `${Math.max(0, Math.ceil(remain))}`;
  }

  private doSkip(): void {
    const i = this.activeIndex;
    if (i < 0) return;
    const p = this.pairs[i];
    this.done.add(i);
    this.activeIndex = -1;
    this.removeToast();
    this.seek(p.to);
    this.showUnskip(p.from);
  }

  private cancelActive(): void {
    this.activeIndex = -1;
    this.removeToast();
  }

  private seek(time: number): void {
    try {
      const dur = Number.isFinite(this.video.duration) && this.video.duration > 0
        ? this.video.duration
        : time;
      this.video.currentTime = Math.max(0, Math.min(time, dur));
    } catch {
      /* ignore */
    }
  }

  private host(): HTMLElement {
    const area =
      (this.video
        .closest('.bpx-player-container')
        ?.querySelector('.bpx-player-video-area') as HTMLElement | null) ||
      (document.querySelector('.bpx-player-video-area') as HTMLElement | null);
    return area ?? document.body;
  }

  private showToast(p: Pair, i: number): void {
    this.removeToast();
    const el = document.createElement('div');
    el.className = 'bss-toast';

    const text = document.createElement('span');
    text.append('检测到空降 ');
    const strong = document.createElement('b');
    strong.textContent = `${fmt(p.from)} → ${fmt(p.to)}`;
    text.append(strong, '，');
    const count = document.createElement('span');
    count.className = 'bss-skip-count';
    count.textContent = '3';
    text.append(count, ' 秒后跳过');

    const skipBtn = document.createElement('button');
    skipBtn.className = 'bss-skip';
    skipBtn.textContent = '立即跳过';
    skipBtn.addEventListener('click', () => this.doSkip());

    const dismissBtn = document.createElement('button');
    dismissBtn.className = 'bss-dismiss';
    dismissBtn.textContent = '不跳过本次';
    dismissBtn.addEventListener('click', () => {
      this.dismissed.add(i);
      this.cancelActive();
    });

    el.append(text, skipBtn, dismissBtn);
    this.host().appendChild(el);
    this.toast = el;
  }

  private removeToast(): void {
    this.toast?.remove();
    this.toast = null;
  }

  private showUnskip(from: number): void {
    this.hideUnskip();
    const el = document.createElement('div');
    el.className = 'bss-toast';

    const label = document.createElement('span');
    label.textContent = '已空降 · ';

    const btn = document.createElement('button');
    btn.className = 'bss-undo';
    btn.textContent = '撤销，回到原处';
    btn.addEventListener('click', () => {
      this.seek(from);
      this.hideUnskip();
    });

    el.append(label, btn);
    this.host().appendChild(el);
    const timeout = window.setTimeout(() => this.hideUnskip(), CONFIG.unskipGraceMs);
    this.unskip = { el, timeout };
  }

  private hideUnskip(): void {
    if (!this.unskip) return;
    clearTimeout(this.unskip.timeout);
    this.unskip.el.remove();
    this.unskip = null;
  }
}

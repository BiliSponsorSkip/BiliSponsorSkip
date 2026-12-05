/**
 * Obscure timestamp extraction from danmaku text.
 *
 * Requirement recap: recognise timestamps encoded as either
 *   - a 3-4 digit run (123 -> 1:23, 0123 -> 01:23, 403 -> 4:03, 346 -> 3:46), or
 *   - two 1-2 digit groups separated by 1-2 non-digit chars (1:23, 1分23,
 *     4月3, 1分7),
 * plus obscure word variants such as 403工程, 400高速, G402列车, 346航班.
 *
 * A *bare* 2-digit number ("30", "17") is deliberately NOT treated as a time on
 * its own: it is far more often ordinary text ("30度", "17分钟"). Two parts must
 * have a separator between them to count.
 *
 * The extractor is intentionally permissive about which strings *look* like a
 * time, but disambiguates using each danmaku's real timeline position later, so
 * we favour recall here. To limit numeric-spam false positives we:
 *   - skip pure runs made of one repeated digit (111, 1111, 222, ...),
 *   - suppress the standalone interpretation of a run that is already consumed
 *     as one half of a "mm:ss" split pair (e.g. "01:23" must not also yield "23"
 *     or "1" as standalone times).
 */

export interface TimestampCandidate {
  /** Interpreted time in seconds (mm:ss -> total seconds). */
  seconds: number;
  /** The raw substring that produced this candidate (for debugging). */
  raw: string;
}

const MAX_SECONDS = 99 * 60 + 59; // 99:59

/** Convert full-width digits / punctuation to ASCII so regexes behave uniformly. */
export function normalizeText(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    if (code >= 0xff10 && code <= 0xff19) {
      // full-width ０-９
      out += String.fromCharCode(code - 0xff10 + 0x30);
    } else if (ch === '：') {
      out += ':';
    } else if (ch === '．' || ch === '。') {
      out += '.';
    } else if (ch === '　') {
      out += ' ';
    } else {
      out += ch;
    }
  }
  return out;
}

interface DigitRun {
  start: number;
  end: number;
  value: string;
}

/** Extract all timestamp candidates from a single danmaku text. */
export function extractTimestamps(input: string): TimestampCandidate[] {
  const text = normalizeText(input);
  const candidates: TimestampCandidate[] = [];
  const seen = new Set<number>();

  const push = (seconds: number, raw: string): void => {
    if (!Number.isFinite(seconds)) return;
    const s = Math.round(seconds);
    if (s < 0 || s > MAX_SECONDS) return;
    if (seen.has(s)) return;
    seen.add(s);
    candidates.push({ seconds: s, raw });
  };

  // Collect maximal digit runs.
  const runs: DigitRun[] = [];
  const runRe = /\d+/g;
  let m: RegExpExecArray | null;
  while ((m = runRe.exec(text)) !== null) {
    runs.push({ start: m.index, end: m.index + m[0].length, value: m[0] });
  }

  const consumed = new Set<number>();

  // 1) Split pairs: digit-run + 1-2 non-digit chars + digit-run -> mm:ss.
  //    Catches "4月3" (1+1), "1分23" (1+2), "01:23" (2+2), etc.
  for (let i = 0; i < runs.length - 1; i++) {
    const a = runs[i];
    const b = runs[i + 1];
    const gap = text.slice(a.end, b.start);
    const gapLen = [...gap].length;
    if (gapLen < 1 || gapLen > 2) continue;
    if (/[\r\n]/.test(gap)) continue;
    // A slash is NOT a mm:ss separator: "1/1", "2/1" are track counters / dates,
    // not "1:01". (Dot is kept so "4.03" still parses.)
    if (/[/\\]/.test(gap)) continue;
    const al = a.value.length;
    const bl = b.value.length;
    if (al < 1 || al > 2) continue;
    if (bl < 1 || bl > 2) continue;
    if (al + bl < 2 || al + bl > 4) continue;
    const min = parseInt(a.value, 10);
    const sec = parseInt(b.value, 10);
    if (sec > 59) continue;
    push(min * 60 + sec, a.value + gap + b.value);
    // These runs are now interpreted as a mm:ss pair; don't also treat each
    // half as a standalone time (avoids e.g. "23" self-matching to 0:23).
    consumed.add(i);
    consumed.add(i + 1);
  }

  // 2) Pure digit runs of 2-4 digits -> mm:ss style (skip consumed runs).
  for (let idx = 0; idx < runs.length; idx++) {
    if (consumed.has(idx)) continue;
    const r = runs[idx];
    const len = r.value.length;
    if (len < 2 || len > 4) continue;

    // Skip spam runs made of a single repeated digit (111, 1111, 222, ...):
    // far more often "hype" spam than a real mm:ss, and a common false-anchor source.
    if (len >= 3 && /^(\d)\1+$/.test(r.value)) continue;

    // Skip product / model numbers embedded between letters on BOTH sides
    // (CR200J, CR220J): a 3-4 digit run whose immediate neighbours are both
    // ASCII letters is a model code, not a time. Chinese-context variants
    // (G402列车, 403工程, 346航班) and hyphenated ones (A340-600) are unaffected
    // because at least one neighbour is not a letter.
    if (len >= 3) {
      const beforeChar = text.slice(r.start - 1, r.start);
      const afterChar = text.slice(r.end, r.end + 1);
      if (/[A-Za-z]/.test(beforeChar) && /[A-Za-z]/.test(afterChar)) continue;
    }

    // Skip obvious calendar years like "2024年".
    if (len === 4 && /^(19|20)\d{2}$/.test(r.value)) {
      const after = text.slice(r.end, r.end + 1);
      if (after === '年' || after === '月' || after === '日') continue;
    }

    if (len === 3) {
      // A BC -> A minutes, BC seconds  (e.g. 403 -> 4:03, 346 -> 3:46)
      const min = parseInt(r.value.slice(0, 1), 10);
      const sec = parseInt(r.value.slice(1), 10);
      if (sec <= 59) push(min * 60 + sec, r.value);
    } else if (len === 4) {
      // AB CD -> AB minutes, CD seconds (e.g. 0123 -> 01:23)
      const min = parseInt(r.value.slice(0, 2), 10);
      const sec = parseInt(r.value.slice(2), 10);
      if (sec <= 59) push(min * 60 + sec, r.value);
    }
    // A bare 2-digit run (len === 2) is intentionally ignored: "30"/"17" are
    // usually plain text ("30度"/"17分钟"), not times. See the header note.
  }

  return candidates;
}

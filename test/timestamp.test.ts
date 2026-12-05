import { describe, it, expect } from 'vitest';
import { extractTimestamps } from '../src/algorithm/timestamp';

function secondsOf(text: string): number[] {
  return extractTimestamps(text)
    .map((c) => c.seconds)
    .sort((a, b) => a - b);
}

describe('extractTimestamps', () => {
  it('parses the canonical explicit forms to 83s (01:23)', () => {
    for (const s of ['0123', '01:23', '1:23', '1分23', '123']) {
      expect(secondsOf(s), s).toContain(83);
    }
  });

  it('parses the obscure word variants', () => {
    expect(secondsOf('4月3')).toContain(243); // 04:03
    expect(secondsOf('403工程')).toContain(243); // 04:03
    expect(secondsOf('400高速')).toContain(240); // 04:00
    expect(secondsOf('G402列车')).toContain(242); // 04:02
    expect(secondsOf('346航班')).toContain(226); // 03:46
  });

  it('normalises full-width digits and colon', () => {
    expect(secondsOf('０１：２３')).toContain(83);
  });

  it('does not treat a calendar year as mm:ss', () => {
    expect(secondsOf('2024年')).not.toContain(1224); // 20:24
  });

  it('ignores spam runs of a single repeated digit (111, 1111, 222)', () => {
    // 111 -> 1:11 = 71s must NOT be produced; same for 1111 -> 11:11.
    expect(secondsOf('111')).not.toContain(71);
    expect(secondsOf('1111')).not.toContain(671);
    expect(secondsOf('222')).toEqual([]);
  });

  it('ignores implausible seconds (>59)', () => {
    // 1080 -> "10:80" is invalid, so 10*60+80 must not appear; and as 4 digits
    // the second pair 80 is > 59 so no candidate is produced from it.
    expect(secondsOf('1080')).not.toContain(680);
  });

  it('does not treat a bare 2-digit number as a timestamp (30度 / 17分钟)', () => {
    expect(secondsOf('30度大区')).toEqual([]);
    expect(secondsOf('17分钟前')).toEqual([]);
    expect(secondsOf('30')).toEqual([]);
  });

  it('still parses two digit groups separated by characters (1分7)', () => {
    expect(secondsOf('1分7')).toContain(67); // 01:07
    expect(secondsOf('1分7秒')).toContain(67);
  });

  it('does not treat slash-separated numbers as mm:ss (1/1, 2/1 counters)', () => {
    expect(secondsOf('小黄鸡の小曲（1/1）')).toEqual([]);
    expect(secondsOf('CR220J（2/1）')).toEqual([]);
    expect(secondsOf('1/1')).toEqual([]);
    expect(secondsOf('2/1')).toEqual([]);
  });

  it('does not treat product/model numbers as times (CR200J, CR220J)', () => {
    expect(secondsOf('CR200J')).toEqual([]); // would otherwise be 2:00 = 120
    expect(secondsOf('CR220J')).toEqual([]); // would otherwise be 3:40 = 220
    expect(secondsOf('《CR200J》')).toEqual([]);
  });

  it('keeps Chinese-context variants and hyphenated models parseable', () => {
    expect(secondsOf('G402列车')).toContain(242); // 04:02
    expect(secondsOf('403工程')).toContain(243); // 04:03
    expect(secondsOf('空客A340-600客机')).toContain(220); // 3:40 (A…- flanks)
  });
});

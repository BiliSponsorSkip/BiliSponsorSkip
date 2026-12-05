import { describe, it, expect } from 'vitest';
import { decodeDanmakuSeg, decodeViewTotal } from '../src/content/proto';

// --- tiny protobuf encoders for building test fixtures ---
function varint(n: number): number[] {
  const out: number[] = [];
  let x = n;
  do {
    let b = x & 0x7f;
    x = Math.floor(x / 128);
    if (x > 0) b |= 0x80;
    out.push(b);
  } while (x > 0);
  return out;
}
function tag(field: number, wire: number): number[] {
  return varint((field << 3) | wire);
}
function lenField(field: number, bytes: number[]): number[] {
  return [...tag(field, 2), ...varint(bytes.length), ...bytes];
}
function varField(field: number, n: number): number[] {
  return [...tag(field, 0), ...varint(n)];
}
function encodeElem(text: string, progress: number, idStr?: string): number[] {
  const parts: number[] = [];
  parts.push(...varField(2, progress));
  parts.push(...lenField(7, [...new TextEncoder().encode(text)]));
  if (idStr !== undefined) {
    parts.push(...lenField(12, [...new TextEncoder().encode(idStr)]));
  }
  return parts;
}

describe('protobuf decoder', () => {
  it('decodes a DmSegMobileReply into danmaku', () => {
    const buf: number[] = [];
    buf.push(...lenField(1, encodeElem('hello', 1234, 'abc')));
    buf.push(...lenField(1, encodeElem('世界', 5678, 'def')));
    const out = decodeDanmakuSeg(new Uint8Array(buf));
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ text: 'hello', posMs: 1234, id: 'abc' });
    expect(out[1]).toMatchObject({ text: '世界', posMs: 5678, id: 'def' });
  });

  it('decodes segment count from DmSegConfig (field 4, total=field 2)', () => {
    const segConfig = [...varField(1, 360000), ...varField(2, 5)];
    const buf = new Uint8Array([...lenField(4, segConfig)]);
    expect(decodeViewTotal(buf)).toBe(5);
  });
});

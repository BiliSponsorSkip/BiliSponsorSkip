/**
 * Minimal, dependency-free protobuf decoder for bilibili danmaku.
 *
 * We only decode the fields we need from `DmSegMobileReply` (seg.so) and
 * `DmWebViewReply` (web/view), by reading the protobuf wire format directly.
 *
 * Relevant schema (field numbers):
 *   message DmSegMobileReply { repeated DanmakuElem elems = 1; ... }
 *   message DanmakuElem {
 *     int64  id       = 1;   // dmid (we prefer idStr)
 *     int32  progress = 2;   // video offset in MILLISECONDS  <-- key field
 *     int32  mode     = 3;
 *     int32  fontsize = 4;
 *     uint32 color    = 5;
 *     string midHash  = 6;
 *     string content  = 7;   // danmaku text             <-- key field
 *     int64  ctime    = 8;
 *     ...
 *     string idStr    = 12;
 *   }
 *   message DmWebViewReply { ... DmSegConfig dmSge = 4; ... } (observed by probe:
 *     field 4 is a sub-message { page_size=1, total=2 })
 */

import type { RawDanmaku } from '../types';

const textDecoder = new TextDecoder('utf-8');

class Reader {
  private bytes: Uint8Array;
  pos = 0;

  constructor(buf: ArrayBuffer | Uint8Array) {
    if (buf instanceof Uint8Array) {
      this.bytes = buf;
    } else {
      this.bytes = new Uint8Array(buf);
    }
  }

  get length(): number {
    return this.bytes.length;
  }

  eof(): boolean {
    return this.pos >= this.bytes.length;
  }

  varint(): bigint {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (this.pos >= this.bytes.length) throw new Error('unexpected EOF in varint');
      const byte = this.bytes[this.pos++];
      result |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) break;
      shift += 7n;
      if (shift > 70n) throw new Error('varint too long');
    }
    return result;
  }

  tag(): { field: number; wire: number } {
    const t = Number(this.varint());
    return { field: t >>> 3, wire: t & 0x7 };
  }

  take(len: number): Uint8Array {
    const start = this.pos;
    this.pos += len;
    return this.bytes.subarray(start, this.pos);
  }

  skip(wire: number): void {
    switch (wire) {
      case 0:
        this.varint();
        break;
      case 1:
        this.pos += 8;
        break;
      case 2: {
        const len = Number(this.varint());
        this.pos += len;
        break;
      }
      case 5:
        this.pos += 4;
        break;
      default:
        throw new Error('unsupported wire type ' + wire);
    }
  }
}

function decodeElem(bytes: Uint8Array): RawDanmaku {
  const r = new Reader(bytes);
  let posMs = 0;
  let text = '';
  let id: string | undefined;

  while (!r.eof()) {
    let tag;
    try {
      tag = r.tag();
    } catch {
      break;
    }
    if (tag.wire === 0) {
      const v = r.varint();
      if (tag.field === 2) posMs = Number(v);
      // ignore other varint fields
    } else if (tag.wire === 2) {
      const len = Number(r.varint());
      const chunk = r.take(len);
      if (tag.field === 7) text = textDecoder.decode(chunk);
      else if (tag.field === 12) id = textDecoder.decode(chunk);
    } else {
      r.skip(tag.wire);
    }
  }
  return { id, text, posMs };
}

/** Decode a `seg.so` response into a list of danmaku. */
export function decodeDanmakuSeg(buf: ArrayBuffer | Uint8Array): RawDanmaku[] {
  const r = new Reader(buf);
  const out: RawDanmaku[] = [];
  while (!r.eof()) {
    let tag;
    try {
      tag = r.tag();
    } catch {
      break;
    }
    if (tag.field === 1 && tag.wire === 2) {
      const len = Number(r.varint());
      out.push(decodeElem(r.take(len)));
    } else {
      r.skip(tag.wire);
    }
  }
  return out;
}

/** Decode the segment count from a `web/view` response (`DmSegConfig.total`). */
export function decodeViewTotal(buf: ArrayBuffer | Uint8Array): number {
  const r = new Reader(buf);
  let total = -1;
  while (!r.eof()) {
    let tag;
    try {
      tag = r.tag();
    } catch {
      break;
    }
    if (tag.wire === 2) {
      const len = Number(r.varint());
      const sub = r.take(len);
      if (tag.field === 4) {
        // DmSegConfig { page_size = 1; total = 2; }
        const sr = new Reader(sub);
        while (!sr.eof()) {
          let t2;
          try {
            t2 = sr.tag();
          } catch {
            break;
          }
          if (t2.wire === 0) {
            const v = sr.varint();
            if (t2.field === 2) total = Number(v);
          } else {
            sr.skip(t2.wire);
          }
        }
      }
    } else {
      r.skip(tag.wire);
    }
  }
  return total;
}

/**
 * Minimal reader for old Excel .xls files (BIFF8, Excel 97-2003), e.g. exports from pharmacy systems / Crystal Reports.
 * Returns the cells of the sheet with the most rows. Values only: text, numbers, booleans (formulas give their cached value).
 */
import * as CFB from "cfb";

type Cell = string | number | boolean | null;

function rk(v: number): number {
  const div100 = v & 1, isInt = v & 2;
  let n: number;
  if (isInt) n = v >> 2;
  else {
    const b = new DataView(new ArrayBuffer(8));
    b.setUint32(4, v & 0xfffffffc, true);
    b.setUint32(0, 0, true);
    n = b.getFloat64(0, true);
  }
  return div100 ? n / 100 : n;
}

export function readXls(data: Uint8Array): Cell[][] {
  const cfb = CFB.read(data, { type: "array" });
  const entry = CFB.find(cfb, "Workbook") ?? CFB.find(cfb, "Book");
  if (!entry?.content) throw new Error("ملف xls مش مفهوم");
  const buf = entry.content instanceof Uint8Array ? entry.content : Uint8Array.from(entry.content as ArrayLike<number>);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let decoder8 = new TextDecoder("windows-1252");
  const u16 = new TextDecoder("utf-16le");

  // 1. Split into records
  const recs: { type: number; off: number; len: number }[] = [];
  for (let p = 0; p + 4 <= buf.length; ) {
    const type = dv.getUint16(p, true), len = dv.getUint16(p + 2, true);
    recs.push({ type, off: p + 4, len });
    p += 4 + len;
  }

  // 2. Shared strings (SST + CONTINUE chunks)
  const sst: string[] = [];
  const sstIdx = recs.findIndex((r) => r.type === 0x00fc);
  if (sstIdx >= 0) {
    const chunks: Uint8Array[] = [buf.subarray(recs[sstIdx].off, recs[sstIdx].off + recs[sstIdx].len)];
    for (let i = sstIdx + 1; i < recs.length && recs[i].type === 0x003c; i++) chunks.push(buf.subarray(recs[i].off, recs[i].off + recs[i].len));
    let ci = 0, p = 8;
    const unique = new DataView(chunks[0].buffer, chunks[0].byteOffset).getUint32(4, true);
    const next = () => { ci++; p = 0; };
    const byte = () => { if (p >= chunks[ci].length) next(); return chunks[ci][p++]; };
    const u16le = () => byte() | (byte() << 8);
    const u32le = () => (u16le() | (u16le() << 16)) >>> 0;
    const skip = (n: number) => { while (n > 0) { if (p >= chunks[ci].length) next(); const k = Math.min(n, chunks[ci].length - p); p += k; n -= k; } };
    for (let s = 0; s < unique && ci < chunks.length; s++) {
      const cch = u16le();
      const flags = byte();
      let wide = flags & 1;
      const runs = flags & 8 ? u16le() : 0;
      const ext = flags & 4 ? u32le() : 0;
      let out = "", left = cch;
      while (left > 0) {
        if (p >= chunks[ci].length) { next(); wide = chunks[ci][p++] & 1; }
        const avail = Math.floor((chunks[ci].length - p) / (wide ? 2 : 1));
        const k = Math.min(left, avail);
        const bytes = chunks[ci].subarray(p, p + k * (wide ? 2 : 1));
        out += wide ? u16.decode(bytes) : decoder8.decode(bytes);
        p += bytes.length; left -= k;
      }
      skip(runs * 4 + ext);
      sst.push(out);
    }
  }

  const xlStr = (off: number, lenBytes: 1 | 2) => {
    const cch = lenBytes === 2 ? dv.getUint16(off, true) : buf[off];
    const flags = buf[off + lenBytes];
    const start = off + lenBytes + 1;
    return flags & 1 ? u16.decode(buf.subarray(start, start + cch * 2)) : decoder8.decode(buf.subarray(start, start + cch));
  };

  // 3. Cells per sheet (each sheet starts with a BOF of type worksheet)
  const sheets: Map<number, Map<number, Cell>>[] = [];
  let cur: Map<number, Map<number, Cell>> | null = null;
  let depth = 0, pendingFormula: [number, number] | null = null;
  const put = (r: number, c: number, v: Cell) => {
    if (!cur) return;
    let row = cur.get(r);
    if (!row) cur.set(r, (row = new Map()));
    row.set(c, v);
  };
  for (const { type, off, len } of recs) {
    switch (type) {
      case 0x0042: { // CODEPAGE
        const cp = dv.getUint16(off, true);
        if (cp === 1256) decoder8 = new TextDecoder("windows-1256");
        break;
      }
      case 0x0809: { // BOF
        depth++;
        const dt = dv.getUint16(off + 2, true);
        if (depth === 1 && dt === 0x0010) { cur = new Map(); sheets.push(cur); }
        break;
      }
      case 0x000a: depth = Math.max(0, depth - 1); if (depth === 0) cur = null; break;
      case 0x00fd: put(dv.getUint16(off, true), dv.getUint16(off + 2, true), sst[dv.getUint32(off + 6, true)] ?? ""); break;
      case 0x0203: put(dv.getUint16(off, true), dv.getUint16(off + 2, true), dv.getFloat64(off + 6, true)); break;
      case 0x027e: put(dv.getUint16(off, true), dv.getUint16(off + 2, true), rk(dv.getInt32(off + 6, true))); break;
      case 0x00bd: { // MULRK
        const r = dv.getUint16(off, true), c0 = dv.getUint16(off + 2, true), n = (len - 6) / 6;
        for (let i = 0; i < n; i++) put(r, c0 + i, rk(dv.getInt32(off + 4 + i * 6 + 2, true)));
        break;
      }
      case 0x0204: put(dv.getUint16(off, true), dv.getUint16(off + 2, true), xlStr(off + 6, 2)); break; // LABEL
      case 0x00d6: put(dv.getUint16(off, true), dv.getUint16(off + 2, true), xlStr(off + 6, 2)); break; // RSTRING
      case 0x0205: { // BOOLERR
        const v = buf[off + 6], isErr = buf[off + 7];
        put(dv.getUint16(off, true), dv.getUint16(off + 2, true), isErr ? null : !!v);
        break;
      }
      case 0x0006: { // FORMULA cached result
        const r = dv.getUint16(off, true), c = dv.getUint16(off + 2, true);
        if (dv.getUint16(off + 12, true) === 0xffff) {
          const t = buf[off + 6];
          if (t === 0) pendingFormula = [r, c];
          else if (t === 1) put(r, c, !!buf[off + 8]);
        } else put(r, c, dv.getFloat64(off + 6, true));
        break;
      }
      case 0x0207: if (pendingFormula) { put(pendingFormula[0], pendingFormula[1], xlStr(off, 2)); pendingFormula = null; } break;
    }
  }

  const best = sheets.sort((a, b) => b.size - a.size)[0];
  if (!best || !best.size) return [];
  const maxRow = Math.max(...best.keys());
  const table: Cell[][] = [];
  for (let r = 0; r <= maxRow; r++) {
    const row = best.get(r);
    if (!row) { table.push([]); continue; }
    const arr: Cell[] = [];
    for (const [c, v] of row) arr[c] = v;
    table.push(Array.from(arr, (v) => (v === undefined ? null : v)));
  }
  return table;
}

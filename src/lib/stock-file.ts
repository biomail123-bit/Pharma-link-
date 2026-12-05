"use client";
/** Read a pharmacy's stock sheet (Excel .xlsx or CSV) into rows for bulk_upsert_inventory. */

export type StockRow = { row: number; barcode: string | null; name: string | null; unit: string | null; price: number | null; quantity: number | null; available: boolean; expiry: string | null; low_stock: number | null };
type Cell = string | number | boolean | Date | null | undefined;
type Key = "barcode" | "name" | "unit" | "price" | "quantity" | "available" | "expiry" | "low_stock";

export const TEMPLATE_HEAD = ["الباركود", "اسم الصنف", "السعر", "الكمية", "متوفر", "تاريخ الصلاحية", "حد النواقص"];

const ALIASES: [Key, string[]][] = [
  ["barcode", ["الباركود", "باركود", "barcode", "كود", "code", "ean"]],
  ["low_stock", ["حدالنواقص", "الحدالأدنى", "الحدالادنى", "حدأدنى", "min", "minimum", "lowstock", "reorder"]],
  ["expiry", ["تاريخالصلاحية", "الصلاحية", "صلاحية", "انتهاء", "expiry", "expire", "exp"]],
  ["price", ["السعر", "سعر", "سعرالبيع", "سبيع", "سعربيع", "سعرالجمهور", "price", "sellprice", "saleprice"]],
  ["unit", ["الوحدة", "الوحده", "وحدة", "unit"]],
  ["quantity", ["الكمية", "كمية", "الرصيد", "رصيد", "العدد", "الموجود", "quantity", "qty", "stock", "balance"]],
  ["available", ["متوفر", "التوفر", "متاح", "available", "availability"]],
  ["name", ["اسمالصنف", "الصنف", "الاسم", "اسم", "المنتج", "الدواء", "name", "product", "item", "description"]],
];
const norm = (s: string) => s.toLowerCase().replace(/[\s_\-.:()]/g, "").replace(/[إأآ]/g, "ا").replace(/ة/g, "ه");
const toLatinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/٫/g, ".").replace(/٬/g, "");

function headerMap(row: Cell[]): Partial<Record<Key, number>> | null {
  const m: Partial<Record<Key, number>> = {};
  row.forEach((c, i) => {
    const h = norm(String(c ?? ""));
    if (!h) return;
    for (const [k, names] of ALIASES) {
      if (m[k] !== undefined) continue;
      if (names.some((n) => { const nn = norm(n); return h === nn || (nn.length > 3 && h.includes(nn)); })) { m[k] = i; return; }
    }
  });
  return m.price !== undefined && (m.barcode !== undefined || m.name !== undefined) ? m : null;
}

function num(c: Cell): number | null {
  if (c == null || c === "") return null;
  if (typeof c === "number") return c;
  const raw = toLatinDigits(String(c)).trim();
  if (!raw) return null;
  const s = raw.replace(/[^0-9.\-]/g, "");
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
function yes(c: Cell): boolean {
  if (c == null || c === "") return true;
  if (typeof c === "boolean") return c;
  if (typeof c === "number") return c > 0;
  const s = norm(String(c));
  return !["لا", "no", "n", "0", "false", "غيرمتوفر", "مشمتوفر", "ناقص", "x"].includes(s);
}
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
function date(c: Cell): string | null {
  if (c == null || c === "") return null;
  if (c instanceof Date) return isNaN(+c) ? "bad" : iso(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate());
  if (typeof c === "number") {
    // Excel serial day number
    const d = new Date(Math.round((c - 25569) * 86400000));
    return isNaN(+d) ? "bad" : iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = toLatinDigits(String(c)).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[-/.](\d{2,4})$/); // month/year: last day of that month
  if (m) {
    const y = m[2].length === 2 ? 2000 + +m[2] : +m[2];
    return iso(y, +m[1], new Date(Date.UTC(y, +m[1], 0)).getUTCDate());
  }
  return "bad";
}

/** Turns a 2D sheet into rows. Finds the header row in the first 10 rows. */
export function sheetToRows(table: Cell[][]): { rows: StockRow[]; problems: { row: number; reason: string }[] } {
  let start = -1, map: Partial<Record<Key, number>> | null = null;
  for (let i = 0; i < Math.min(10, table.length); i++) {
    map = headerMap(table[i] ?? []);
    if (map) { start = i; break; }
  }
  if (!map) throw new Error("مش لاقي عناوين الأعمدة. لازم يكون فيه عمود «السعر» وعمود «الباركود» أو «اسم الصنف». نزّل القالب وامشي عليه.");
  const rows: StockRow[] = [], problems: { row: number; reason: string }[] = [];
  const get = (r: Cell[], k: Key) => (map![k] === undefined ? null : r[map![k]!]);
  for (let i = start + 1; i < table.length; i++) {
    const r = table[i] ?? [];
    const rowNo = i + 1;
    const barcode = get(r, "barcode") == null ? null : toLatinDigits(String(get(r, "barcode"))).replace(/\s/g, "") || null;
    const name = String(get(r, "name") ?? "").trim() || null;
    if (!barcode && !name) continue; // empty line
    const price = num(get(r, "price")), quantity = num(get(r, "quantity")), low = num(get(r, "low_stock")), expiry = date(get(r, "expiry"));
    if (price == null && quantity == null) continue; // totals / footer lines
    if (Number.isNaN(price) || Number.isNaN(quantity) || Number.isNaN(low)) { problems.push({ row: rowNo, reason: "رقم مكتوب غلط" }); continue; }
    if (price == null) { problems.push({ row: rowNo, reason: "السعر ناقص" }); continue; }
    if (expiry === "bad") { problems.push({ row: rowNo, reason: "تاريخ الصلاحية مش مفهوم (اكتبه كده 31/12/2027)" }); continue; }
    const unit = String(get(r, "unit") ?? "").trim() || null;
    // Pharmacy systems count strips as fractions of a box (0.5 box). Some strips left still means "available".
    const qty = quantity == null ? null : quantity <= 0 ? 0 : quantity < 1 ? 1 : Math.floor(quantity); // negative balance = none left
    rows.push({ row: rowNo, barcode, name, unit, price, quantity: qty, available: yes(get(r, "available")), expiry, low_stock: low == null ? null : Math.round(low) });
  }
  return { rows, problems };
}

function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const first = text.split("\n", 1)[0];
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : first.includes("\t") && !first.includes(",") ? "\t" : ",";
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); out.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}

export async function readStockFile(file: File) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt") || file.type === "text/csv") return sheetToRows(parseCsv(await file.text()));
  if (name.endsWith(".xls")) {
    const { readXls } = await import("./xls-biff");
    return sheetToRows(readXls(new Uint8Array(await file.arrayBuffer())));
  }
  const { readSheet } = await import("read-excel-file/browser");
  return sheetToRows((await readSheet(file)) as Cell[][]);
}

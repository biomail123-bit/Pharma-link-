"use client";
import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { usePharmacy } from "@/lib/pharmacy";
import { downloadCsv } from "@/lib/csv";
import { errText } from "@/lib/format";
import { readStockFile, TEMPLATE_HEAD, type StockRow } from "@/lib/stock-file";
import { Button, Card, ErrorBox, IconTile } from "@/components/ui";

type Result = { added: number; updated: number; created: number; hidden: number; not_found: { row: number; name: string | null; barcode: string | null }[]; invalid: { row: number; name: string | null; reason: string }[] };

export function downloadTemplate() {
  downloadCsv("pharmalink-stock-template.csv", [
    TEMPLATE_HEAD,
    ["6221025012345", "بنادول أدفانس 500 مجم", 38, 20, "نعم", "31/12/2027", 5],
    ["", "أوجمنتين 1 جم", 118, 0, "لا", "06/2027", ""],
  ]);
}

export function StockUpload({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { ph } = usePharmacy();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<string | null>(null);
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [problems, setProblems] = useState<{ row: number; reason: string }[]>([]);
  const [hideMissing, setHideMissing] = useState(false);
  const [createMissing, setCreateMissing] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(null); setRes(null); setRows(null); setFile(f.name);
    try {
      const r = await readStockFile(f);
      if (!r.rows.length) throw new Error("الملف مفيهوش أصناف.");
      setRows(r.rows); setProblems(r.problems);
    } catch (e) {
      setErr(errText(e));
    }
  };
  const upload = async () => {
    if (!rows) return;
    setBusy(true); setErr(null);
    const sb = supabase();
    const total: Result = { added: 0, updated: 0, created: 0, hidden: 0, not_found: [], invalid: [] };
    const ids: string[] = [];
    const SIZE = 250;
    try {
      for (let i = 0; i < rows.length; i += SIZE) {
        setProgress(Math.round((i / rows.length) * 100));
        const { data, error } = await sb.rpc("bulk_upsert_inventory", { p_pharmacy: ph.id, p_rows: rows.slice(i, i + SIZE), p_create_missing: createMissing });
        if (error) throw new Error(`${errText(error)} (عند السطر ${rows[i].row})`);
        const d = data as Result & { product_ids: string[] };
        total.added += d.added; total.updated += d.updated; total.created += d.created;
        total.not_found.push(...d.not_found); total.invalid.push(...d.invalid); ids.push(...d.product_ids);
      }
      if (hideMissing && ids.length) {
        const { data, error } = await sb.rpc("hide_inventory_except", { p_pharmacy: ph.id, p_keep: ids });
        if (error) throw error;
        total.hidden = data as number;
      }
      setRes(total); setRows(null);
    } catch (e) {
      setErr(errText(e) + (total.added + total.updated ? ` — اتحفظ ${total.added + total.updated} صنف قبل المشكلة، ارفع الملف تاني بعد التصحيح.` : ""));
    } finally {
      setBusy(false); setProgress(null);
      onDone();
    }
  };

  return (
    <Card className="flex flex-col gap-3 border-brand/40">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-bold"><IconTile emoji="📥" tint="#e6f6f1" small /> رفع المخزون من ملف إكسل</h3>
        <button onClick={onClose} className="text-sm text-muted">إغلاق</button>
      </div>
      <ol className="list-inside list-decimal text-sm text-muted">
        <li>نزّل القالب أو «مخزونك الحالي»، وافتحه في إكسل.</li>
        <li>اكتب الباركود أو اسم الصنف، والسعر، والكمية، وتاريخ الصلاحية لو حابب.</li>
        <li>احفظه (xlsx أو xls أو CSV) وارفعه هنا، أو ارفع الملف اللي بيطلع من برنامج الصيدلية مباشرة. الأصناف الموجودة بتتحدّث، والجديدة بتتضاف.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className="py-2" onClick={downloadTemplate}>⬇️ تحميل القالب</Button>
        <Button className="py-2" onClick={() => input.current?.click()}>📄 اختار الملف</Button>
        <input ref={input} type="file" aria-label="ملف المخزون" accept=".xlsx,.xls,.csv,application/vnd.ms-excel,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
          onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {err && <ErrorBox>{err}</ErrorBox>}

      {rows && (
        <div className="flex flex-col gap-2 rounded-xl bg-[#f3f8f6] p-3 text-sm">
          <p><b>{file}</b>: لقينا {rows.length} صنف{problems.length > 0 && `، و${problems.length} سطر فيه مشكلة هيتساب`}.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-xs">
              <thead><tr className="text-muted">{["سطر", "الباركود", "الصنف", "السعر", "الكمية", "متوفر", "الصلاحية"].map((h) => <th key={h} className="p-1 text-right font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {rows.slice(0, 5).map((r) => (
                  <tr key={r.row} className="border-t border-line">
                    <td className="p-1">{r.row}</td><td className="p-1" dir="ltr">{r.barcode ?? "—"}</td><td className="p-1">{r.name ?? "—"}</td>
                    <td className="p-1">{r.price ?? "—"}</td><td className="p-1">{r.quantity ?? "—"}</td><td className="p-1">{r.available ? "نعم" : "لا"}</td><td className="p-1">{r.expiry ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 5 && <p className="text-xs text-muted">و{rows.length - 5} صنف كمان…</p>}
          {problems.slice(0, 5).map((p) => <p key={p.row} className="text-xs text-danger">سطر {p.row}: {p.reason}</p>)}
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={hideMissing} onChange={(e) => setHideMissing(e.target.checked)} className="mt-1" />
            <span>الملف ده هو كل المخزون: أي صنف مش موجود فيه يتعلّم «غير متوفر».</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} className="mt-1" />
            <span>الأصناف اللي مش في كتالوج المنصة تتضاف كأصناف جديدة، وتظهر للعملاء بعد مراجعة الإدارة.</span>
          </label>
          <Button busy={busy} onClick={upload}>{progress != null ? `جاري الرفع… ${progress}%` : `رفع ${rows.length} صنف`}</Button>
        </div>
      )}

      {res && (
        <div role="status" className="flex flex-col gap-1 rounded-xl bg-ok-soft p-3 text-sm">
          <p className="font-semibold text-ok">✅ تم: {res.added} صنف جديد، و{res.updated} صنف اتحدّث{res.hidden > 0 && `، و${res.hidden} صنف اتعلّم غير متوفر`}.</p>
          {res.created > 0 && <p className="text-ink">🆕 منهم {res.created} صنف مكانش في كتالوج المنصة، اتضاف ومستني مراجعة الإدارة قبل ما يظهر للعملاء.</p>}
          {res.not_found.length > 0 && (
            <details className="text-ink">
              <summary className="cursor-pointer">{res.not_found.length} صنف مش لاقيينه في الكتالوج</summary>
              <ul className="mt-1 list-inside list-disc text-xs text-muted">
                {res.not_found.slice(0, 50).map((n) => <li key={n.row}>سطر {n.row}: {n.name ?? ""} {n.barcode && <span dir="ltr">({n.barcode})</span>}</li>)}
              </ul>
              <p className="mt-1 text-xs text-muted">ضيفهم من «+ إضافة منتج» واقترحهم للإدارة، أو صحّح الباركود.</p>
            </details>
          )}
          {res.invalid.length > 0 && (
            <details className="text-ink">
              <summary className="cursor-pointer">{res.invalid.length} سطر فيه مشكلة</summary>
              <ul className="mt-1 list-inside list-disc text-xs text-muted">{res.invalid.slice(0, 50).map((n) => <li key={n.row}>سطر {n.row}: {n.name ?? ""} · {n.reason}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}

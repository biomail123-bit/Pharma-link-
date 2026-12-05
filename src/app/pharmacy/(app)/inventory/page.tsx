"use client";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { errText, freshnessOf, productLabel, timeAgo, FRESHNESS_LABEL, REG_CLASS_LABEL } from "@/lib/format";
import { Chips, PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, cx, inputCls } from "@/components/ui";
import { downloadCsv } from "@/lib/csv";
import { expiresSoon, expiryLabel, isLow, LOW_STOCK_DEFAULT } from "@/lib/stock-alerts";
import { StockUpload } from "./upload";

type Row = {
  id: string; product_id: string; price: number; quantity: number | null; is_available: boolean; last_updated_at: string; expiry_date: string | null; low_stock_at: number | null;
  products: { name_ar: string; name_en: string | null; strength: string | null; dosage_form: string | null; pack_size: string | null; barcode: string | null; status: string; regulatory_class: string } | null;
};
type Edit = { price: string; qty: string; avail: boolean; exp: string };
type Filter = "all" | "stale" | "off" | "pending" | "low" | "expiry";

export default function Inventory() {
  const { ph } = usePharmacy();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);

  const inv = useLoad(async () => must(await supabase().from("pharmacy_inventory").select("id, product_id, price, quantity, is_available, last_updated_at, expiry_date, low_stock_at, products(name_ar, name_en, strength, dosage_form, pack_size, barcode, status, regulatory_class)").eq("pharmacy_id", ph.id).order("last_updated_at").limit(2000)) as unknown as Row[], [ph.id]);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (inv.data ?? []).filter((r) => {
      if (t && !`${r.products?.name_ar} ${r.products?.name_en} ${r.products?.barcode}`.toLowerCase().includes(t)) return false;
      if (filter === "stale") return freshnessOf(r.last_updated_at) === "stale";
      if (filter === "off") return !r.is_available;
      if (filter === "pending") return r.products?.status !== "approved";
      if (filter === "low") return isLow(r);
      if (filter === "expiry") return expiresSoon(r);
      return true;
    });
  }, [inv.data, q, filter]);
  const staleIds = (inv.data ?? []).filter((r) => freshnessOf(r.last_updated_at) !== "fresh").map((r) => r.id);

  const lowCount = (inv.data ?? []).filter((r) => isLow(r)).length;
  const expCount = (inv.data ?? []).filter((r) => expiresSoon(r)).length;
  const exportCurrent = () =>
    downloadCsv("pharmalink-my-stock.csv", [
      ["الباركود", "اسم الصنف", "السعر", "الكمية", "متوفر", "تاريخ الصلاحية", "حد النواقص"],
      ...(inv.data ?? []).map((r) => [r.products?.barcode ?? "", [r.products?.name_ar, r.products?.strength].filter(Boolean).join(" "), r.price, r.quantity ?? "", r.is_available ? "نعم" : "لا", r.expiry_date ?? "", r.low_stock_at ?? ""]),
    ]);
  const ed = (r: Row): Edit => edits[r.id] ?? { price: String(r.price), qty: r.quantity == null ? "" : String(r.quantity), avail: r.is_available, exp: r.expiry_date ?? "" };
  const dirty = (r: Row) => {
    const e = edits[r.id];
    return !!e && (Number(e.price) !== Number(r.price) || (e.qty === "" ? null : Number(e.qty)) !== r.quantity || e.avail !== r.is_available || (e.exp || null) !== r.expiry_date);
  };
  const save = async (r: Row) => {
    const e = ed(r);
    if (!(Number(e.price) > 0)) return setMsg({ ok: false, text: "السعر يجب أن يكون أكبر من صفر" });
    if (e.qty !== "" && !(Number.isInteger(Number(e.qty)) && Number(e.qty) >= 0)) return setMsg({ ok: false, text: "الكمية رقم صحيح أو اتركها فارغة" });
    setBusy(r.id);
    const { error } = await supabase().from("pharmacy_inventory").update({ price: Number(e.price), quantity: e.qty === "" ? null : Number(e.qty), is_available: e.avail, expiry_date: e.exp || null }).eq("id", r.id);
    setBusy(null);
    if (error) return setMsg({ ok: false, text: errText(error) });
    const n = { ...edits }; delete n[r.id]; setEdits(n);
    inv.reload();
  };
  const confirmAll = async (ids: string[]) => {
    if (!ids.length) return;
    setBusy("confirm");
    const { data, error } = await supabase().rpc("confirm_inventory", { p_ids: ids });
    setBusy(null);
    if (error) return setMsg({ ok: false, text: errText(error) });
    setMsg({ ok: true, text: `تم تأكيد ${data} منتج كما هو (السعر والتوفر بدون تغيير).` });
    inv.reload();
  };
  const remove = async (r: Row) => {
    setBusy(r.id);
    const { error } = await supabase().from("pharmacy_inventory").delete().eq("id", r.id);
    setBusy(null);
    if (error) return setMsg({ ok: false, text: errText(error) });
    inv.reload();
  };

  return (
    <>
      <PageHead
        title="المخزون والأسعار"
        sub="العميل يرى السعر والتوفر وتاريخ آخر تحديث (وليس الكمية). كلما حدّثت أكثر زادت ثقة العملاء."
        action={<div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setUploading(true)}>📥 رفع ملف إكسل</Button><Button variant="secondary" disabled={!inv.data?.length} onClick={exportCurrent}>⬇️ تحميل مخزونك</Button><Button variant="secondary" busy={busy === "confirm"} disabled={!staleIds.length} onClick={() => confirmAll(staleIds)}>تأكيد كل ما لم يتحدث اليوم ({staleIds.length})</Button><Button onClick={() => setAdding(true)}>+ إضافة منتج</Button></div>}
      />
      {uploading && <StockUpload onClose={() => setUploading(false)} onDone={() => inv.reload()} />}
      {(lowCount > 0 || expCount > 0) && (
        <div className="grid gap-2 md:grid-cols-2">
          {lowCount > 0 && <button onClick={() => setFilter("low")} className="flex items-center gap-3 rounded-2xl border border-warn/30 bg-warn-soft p-3 text-right text-sm text-warn"><span className="text-2xl">📉</span><span><b>{lowCount} صنف قرّب يخلص</b><br />الكمية وصلت لحد النواقص ({LOW_STOCK_DEFAULT} أو اللي انت محدده). اطلبهم من المورد.</span></button>}
          {expCount > 0 && <button onClick={() => setFilter("expiry")} className="flex items-center gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-3 text-right text-sm text-danger"><span className="text-2xl">⏰</span><span><b>{expCount} صنف صلاحيته قرّبت تخلص</b><br />خلال 60 يوم أو خلصت. راجعهم أو اعمل عليهم عرض.</span></button>}
        </div>
      )}
      {adding && <AddProduct existing={new Set((inv.data ?? []).map((r) => r.product_id))} onClose={() => setAdding(false)} onAdded={() => inv.reload()} />}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="بحث في المخزون" placeholder="ابحث بالاسم أو الباركود" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls + " max-w-72 py-2"} />
        <Chips label="تصفية" value={filter} onChange={setFilter} options={[["all", "الكل"], ["low", `قرّب يخلص (${lowCount})`], ["expiry", `صلاحية قريبة (${expCount})`], ["stale", "تحديث قديم"], ["off", "غير متوفر"], ["pending", "بانتظار اعتماد المنتج"]]} />
      </div>
      {msg && <p role="status" className={cx("rounded-xl p-3 text-sm", msg.ok ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger")}>{msg.text}</p>}
      {inv.loading && !inv.data && <Loading />}
      {inv.error && <ErrorBox onRetry={inv.reload}>{inv.error}</ErrorBox>}
      {inv.data?.length === 0 && <Empty title="لم تضف منتجات بعد" body="أضف المنتجات المتوفرة عندك من الكتالوج لتظهر للعملاء في البحث." />}
      {!!rows.length && (
        <Table head={["المنتج", "السعر (ج.م)", "الكمية (اختياري)", "الصلاحية", "التوفر", "آخر تحديث", ""]} minWidth={1040}>
          {rows.map((r) => {
            const e = ed(r);
            const f = freshnessOf(r.last_updated_at);
            const set = (patch: Partial<Edit>) => setEdits({ ...edits, [r.id]: { ...e, ...patch } });
            return (
              <tr key={r.id}>
                <td>
                  <p className="font-semibold">{r.products?.name_ar}</p>
                  <p className="text-xs text-muted">{productLabel(r.products ?? {})}{r.products?.barcode ? ` · ${r.products.barcode}` : ""}</p>
                  {r.products?.status !== "approved" && <Badge tone="warn">بانتظار اعتماد الإدارة</Badge>}
                  {r.products?.regulatory_class === "prescription" && <Badge>{REG_CLASS_LABEL.prescription}</Badge>}
                </td>
                <td><input aria-label="السعر" type="number" min="0" step="0.25" value={e.price} onChange={(x) => set({ price: x.target.value })} className="w-24 rounded-lg border border-[#cfd9d5] px-2 py-1.5 text-center" /></td>
                <td><input aria-label="الكمية" type="number" min="0" step="1" placeholder="غير محدد" value={e.qty} onChange={(x) => set({ qty: x.target.value })} className="w-24 rounded-lg border border-[#cfd9d5] px-2 py-1.5 text-center" />{isLow(r) && <div><Badge tone="warn">قرّب يخلص</Badge></div>}</td>
                <td>
                  <input aria-label="تاريخ الصلاحية" type="date" value={e.exp} onChange={(x) => set({ exp: x.target.value })} className="w-36 rounded-lg border border-[#cfd9d5] px-2 py-1.5" />
                  {(() => { const l = expiryLabel(r.expiry_date); return l && l.tone !== "ok" ? <div><Badge tone={l.tone}>{l.text}</Badge></div> : null; })()}
                </td>
                <td><button onClick={() => set({ avail: !e.avail })} aria-pressed={e.avail} className={cx("min-w-24 rounded-lg border px-3 py-1.5 text-[13px]", e.avail ? "border-ok bg-ok-soft text-ok" : "border-danger bg-danger-soft text-danger")}>{e.avail ? "متوفر" : "غير متوفر"}</button></td>
                <td><Badge tone={f === "fresh" ? "ok" : f === "stale" ? "warn" : "neutral"}>{timeAgo(r.last_updated_at)}</Badge><div className="text-[11px] text-muted">{FRESHNESS_LABEL[f]}</div></td>
                <td>
                  <div className="flex gap-1.5">
                    {dirty(r) ? (
                      <Button className="px-3 py-1.5 text-[13px]" busy={busy === r.id} onClick={() => save(r)}>حفظ</Button>
                    ) : (
                      <Button variant="secondary" className="px-3 py-1.5 text-[13px]" busy={busy === r.id} onClick={() => confirmAll([r.id])}>تأكيد</Button>
                    )}
                    <button onClick={() => remove(r)} className="px-2 text-[13px] text-danger" aria-label={`حذف ${r.products?.name_ar}`}>حذف</button>
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}

type Hit = { id: string; name_ar: string; name_en: string | null; strength: string | null; dosage_form: string | null; pack_size: string | null; barcode: string | null };

function AddProduct({ existing, onClose, onAdded }: { existing: Set<string>; onClose: () => void; onAdded: () => void }) {
  const { ph } = usePharmacy();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [pick, setPick] = useState<Hit | null>(null);
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("");
  const [suggest, setSuggest] = useState(false);
  const [s, setS] = useState({ name_ar: "", name_en: "", strength: "", dosage_form: "", pack_size: "", barcode: "", regulatory_class: "otc" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const search = async () => {
    if (q.trim().length < 2) return;
    const { data, error } = await supabase().from("products").select("id, name_ar, name_en, strength, dosage_form, pack_size, barcode")
      .or(`search_text.ilike.%${q.trim().toLowerCase().replace(/[%,()]/g, "")}%,barcode.eq.${q.trim().replace(/[^0-9A-Za-z]/g, "") || "x"}`).eq("status", "approved").limit(20);
    if (error) return setErr(errText(error));
    setHits(data as Hit[]);
  };
  const add = async (productId: string) => {
    if (!(Number(price) > 0)) return setErr("اكتب السعر");
    setBusy(true); setErr(null);
    const { error } = await supabase().from("pharmacy_inventory").insert({ pharmacy_id: ph.id, product_id: productId, price: Number(price), quantity: qty === "" ? null : Number(qty), is_available: true });
    setBusy(false);
    if (error) return setErr(errText(error));
    setDone("تمت الإضافة"); setPick(null); setPrice(""); setQty(""); onAdded();
  };
  const submitSuggest = async () => {
    if (s.name_ar.trim().length < 2) return setErr("اكتب اسم المنتج");
    if (!(Number(price) > 0)) return setErr("اكتب السعر");
    setBusy(true); setErr(null);
    const { data: u } = await supabase().auth.getUser();
    const { data, error } = await supabase().from("products").insert({
      name_ar: s.name_ar.trim(), name_en: s.name_en.trim() || null, strength: s.strength.trim() || null, dosage_form: s.dosage_form.trim() || null,
      pack_size: s.pack_size.trim() || null, barcode: s.barcode.trim() || null, regulatory_class: s.regulatory_class,
      status: "pending", suggested_by_pharmacy: ph.id, created_by: u.user!.id, is_demo: false,
    }).select("id").single();
    if (error) { setBusy(false); return setErr(errText(error)); }
    await add(data.id);
    setDone("تم إرسال المنتج للإدارة للاعتماد وإضافته لمخزونك. سيظهر للعملاء بعد الاعتماد.");
    setSuggest(false);
  };

  return (
    <Card className="flex flex-col gap-3 border-brand/40">
      <div className="flex items-center justify-between"><h3 className="font-bold">إضافة منتج للمخزون</h3><button onClick={onClose} className="text-sm text-muted">إغلاق</button></div>
      {!suggest ? (
        <>
          <form onSubmit={(e) => { e.preventDefault(); search(); }} className="flex gap-2">
            <input aria-label="ابحث في الكتالوج" placeholder="ابحث في الكتالوج بالاسم أو الباركود" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} />
            <Button className="py-2">بحث</Button>
          </form>
          {hits?.length === 0 && <p className="text-sm text-muted">لا يوجد في الكتالوج. <button onClick={() => { setSuggest(true); setS({ ...s, name_ar: q }); }} className="font-semibold text-brand">اقترح منتجًا جديدًا</button></p>}
          <div className="flex flex-col gap-1">
            {hits?.map((h) => (
              <div key={h.id} className={cx("flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5", pick?.id === h.id ? "border-brand" : "border-line")}>
                <div><p className="font-semibold">{h.name_ar}</p><p className="text-xs text-muted">{productLabel(h)}{h.barcode ? ` · ${h.barcode}` : ""}</p></div>
                {existing.has(h.id) ? <Badge>موجود في مخزونك</Badge> : pick?.id === h.id ? (
                  <div className="flex items-center gap-2">
                    <input aria-label="السعر" type="number" placeholder="السعر" value={price} onChange={(e) => setPrice(e.target.value)} className="w-24 rounded-lg border border-[#cfd9d5] px-2 py-1.5" />
                    <input aria-label="الكمية" type="number" placeholder="الكمية" value={qty} onChange={(e) => setQty(e.target.value)} className="w-20 rounded-lg border border-[#cfd9d5] px-2 py-1.5" />
                    <Button className="py-1.5" busy={busy} onClick={() => add(h.id)}>إضافة</Button>
                  </div>
                ) : <Button variant="secondary" className="py-1.5" onClick={() => { setPick(h); setDone(null); }}>اختيار</Button>}
              </div>
            ))}
          </div>
          {hits && hits.length > 0 && <button onClick={() => setSuggest(true)} className="self-start text-sm text-brand">المنتج غير موجود؟ اقترح منتجًا جديدًا</button>}
        </>
      ) : (
        <div className="grid gap-2 md:grid-cols-3">
          <Field label="الاسم بالعربي" id="s1"><input id="s1" value={s.name_ar} onChange={(e) => setS({ ...s, name_ar: e.target.value })} className={inputCls} /></Field>
          <Field label="الاسم بالإنجليزي" id="s2"><input id="s2" dir="ltr" value={s.name_en} onChange={(e) => setS({ ...s, name_en: e.target.value })} className={inputCls} /></Field>
          <Field label="الباركود" id="s3"><input id="s3" dir="ltr" value={s.barcode} onChange={(e) => setS({ ...s, barcode: e.target.value })} className={inputCls} /></Field>
          <Field label="التركيز" id="s4"><input id="s4" value={s.strength} onChange={(e) => setS({ ...s, strength: e.target.value })} className={inputCls} /></Field>
          <Field label="الشكل الدوائي" id="s5"><input id="s5" value={s.dosage_form} onChange={(e) => setS({ ...s, dosage_form: e.target.value })} className={inputCls} /></Field>
          <Field label="العبوة" id="s6"><input id="s6" value={s.pack_size} onChange={(e) => setS({ ...s, pack_size: e.target.value })} className={inputCls} /></Field>
          <Field label="التصنيف" id="s7">
            <select id="s7" value={s.regulatory_class} onChange={(e) => setS({ ...s, regulatory_class: e.target.value })} className={inputCls}>
              {Object.entries(REG_CLASS_LABEL).filter(([k]) => k !== "controlled").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="سعرك (ج.م)" id="s8"><input id="s8" type="number" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} /></Field>
          <div className="flex items-end gap-2"><Button busy={busy} onClick={submitSuggest}>إرسال للاعتماد</Button><Button variant="secondary" onClick={() => setSuggest(false)}>رجوع</Button></div>
        </div>
      )}
      {err && <ErrorBox>{err}</ErrorBox>}
      {done && <p className="text-sm text-ok">{done}</p>}
    </Card>
  );
}

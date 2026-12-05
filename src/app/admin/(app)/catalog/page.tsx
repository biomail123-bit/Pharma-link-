"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { REG_CLASS_LABEL, errText, productLabel } from "@/lib/format";
import { Chips, PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

type P = { id: string; name_ar: string; name_en: string | null; brand: string | null; manufacturer: string | null; barcode: string | null; active_ingredient: string | null; strength: string | null; dosage_form: string | null; pack_size: string | null; category_id: number | null; regulatory_class: string; status: string; is_active: boolean; is_demo: boolean; pharmacies: { name_ar: string } | null };
const EMPTY = { name_ar: "", name_en: "", brand: "", manufacturer: "", barcode: "", active_ingredient: "", strength: "", dosage_form: "", pack_size: "", category_id: "", regulatory_class: "otc" };
type Form = typeof EMPTY;

export default function Catalog() {
  const { isSuper } = useAdmin();
  const [st, setSt] = useState<"pending" | "approved" | "rejected">("pending");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ id: string | null; f: Form } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cats = useLoad(async () => must(await supabase().from("categories").select("id, name_ar").order("sort")) as { id: number; name_ar: string }[], []);
  const list = useLoad(async () => {
    let x = supabase().from("products").select("id, name_ar, name_en, brand, manufacturer, barcode, active_ingredient, strength, dosage_form, pack_size, category_id, regulatory_class, status, is_active, is_demo, pharmacies:suggested_by_pharmacy(name_ar)").eq("status", st);
    const t = q.trim().toLowerCase().replace(/[%,()]/g, "");
    if (t) x = x.or(`search_text.ilike.%${t}%,barcode.eq.${t.replace(/[^0-9a-z]/g, "") || "x"}`);
    return must(await x.order("created_at", { ascending: false }).limit(300)) as unknown as P[];
  }, [st, q]);

  const [bulk, setBulk] = useState<"idle" | "ask" | "busy">("idle");
  const pendingCount = useLoad(async () => (await supabase().from("products").select("id", { count: "exact", head: true }).eq("status", "pending")).count ?? 0, [list.data]);
  const approveAll = async () => {
    setBulk("busy");
    const { error } = await supabase().from("products").update({ status: "approved" }).eq("status", "pending");
    setBulk("idle");
    if (error) return setErr(errText(error));
    list.reload();
  };
  const setStatus = async (p: P, status: string) => {
    const { error } = await supabase().from("products").update({ status }).eq("id", p.id);
    if (error) return setErr(errText(error));
    list.reload();
  };
  const save = async () => {
    if (!form) return;
    const f = form.f;
    if (f.name_ar.trim().length < 2) return setErr("الاسم مطلوب");
    const row = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, k === "category_id" ? (v ? Number(v) : null) : typeof v === "string" ? v.trim() || null : v])) as Record<string, unknown>;
    row.name_ar = f.name_ar.trim(); row.regulatory_class = f.regulatory_class;
    const sb = supabase();
    const { error } = form.id ? await sb.from("products").update(row).eq("id", form.id) : await sb.from("products").insert({ ...row, status: "approved", is_demo: false });
    if (error) return setErr(errText(error));
    setForm(null); setErr(null); list.reload();
  };
  const toForm = (p: P): Form => ({ name_ar: p.name_ar, name_en: p.name_en ?? "", brand: p.brand ?? "", manufacturer: p.manufacturer ?? "", barcode: p.barcode ?? "", active_ingredient: p.active_ingredient ?? "", strength: p.strength ?? "", dosage_form: p.dosage_form ?? "", pack_size: p.pack_size ?? "", category_id: p.category_id ? String(p.category_id) : "", regulatory_class: p.regulatory_class });
  const fld = (k: keyof Form, label: string, ltr = false) => (
    <Field label={label} id={`f-${k}`}><input id={`f-${k}`} dir={ltr ? "ltr" : undefined} value={form!.f[k]} onChange={(e) => setForm({ ...form!, f: { ...form!.f, [k]: e.target.value } })} className={inputCls} /></Field>
  );

  return (
    <>
      <PageHead title="الكتالوج" sub="كتالوج المنتجات الموحد. المنتجات التي تقترحها الصيدليات تظهر للعملاء بعد الاعتماد فقط." action={isSuper && <Button onClick={() => setForm({ id: null, f: EMPTY })}>+ منتج جديد</Button>} />
      {form && (
        <Card className="grid gap-3 md:grid-cols-4">
          {fld("name_ar", "الاسم بالعربي")}{fld("name_en", "الاسم بالإنجليزي", true)}{fld("barcode", "الباركود", true)}{fld("active_ingredient", "المادة الفعالة")}
          {fld("strength", "التركيز")}{fld("dosage_form", "الشكل")}{fld("pack_size", "العبوة")}{fld("brand", "الماركة")}{fld("manufacturer", "الشركة المصنعة")}
          <Field label="القسم" id="f-cat"><select id="f-cat" value={form.f.category_id} onChange={(e) => setForm({ ...form, f: { ...form.f, category_id: e.target.value } })} className={inputCls}><option value="">—</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}</select></Field>
          <Field label="التصنيف التنظيمي" id="f-reg"><select id="f-reg" value={form.f.regulatory_class} onChange={(e) => setForm({ ...form, f: { ...form.f, regulatory_class: e.target.value } })} className={inputCls}>{Object.entries(REG_CLASS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <div className="flex items-end gap-2"><Button onClick={save}>حفظ</Button><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button></div>
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="بحث" placeholder="الاسم أو الباركود" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls + " max-w-72 py-2"} />
        <Chips label="الحالة" value={st} onChange={setSt} options={[["pending", "بانتظار الاعتماد"], ["approved", "معتمدة"], ["rejected", "مرفوضة"]]} />
      </div>
      {isSuper && st === "pending" && !!pendingCount.data && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-brand-soft p-3 text-sm">
          <span className="flex-1">فيه {pendingCount.data} صنف مستني الاعتماد (أغلبها من ملفات مخزون الصيدليات). الأصناف دي بتتسجل «بدون روشتة» لحد ما تعدّل تصنيفها.</span>
          {bulk === "ask" ? (
            <><Button className="py-2" onClick={approveAll}>أيوه، اعتمدهم كلهم</Button><Button variant="secondary" className="py-2" onClick={() => setBulk("idle")}>لا</Button></>
          ) : <Button className="py-2" busy={bulk === "busy"} onClick={() => setBulk("ask")}>اعتماد الكل ({pendingCount.data})</Button>}
        </div>
      )}
      {err && <ErrorBox>{err}</ErrorBox>}
      {list.loading && <Loading />}
      {list.data?.length === 0 && <Empty title="لا توجد منتجات" />}
      {!!list.data?.length && (
        <Table head={["المنتج", "الباركود", "القسم", "التصنيف", "مقترح من", ""]} minWidth={900}>
          {list.data.map((p) => (
            <tr key={p.id}>
              <td><p className="font-semibold">{p.name_ar}</p><p className="text-xs text-muted">{productLabel(p)}{p.active_ingredient && ` · ${p.active_ingredient}`}</p>{p.is_demo && <Badge>تجريبي</Badge>}</td>
              <td dir="ltr" className="text-right">{p.barcode ?? "—"}</td>
              <td>{cats.data?.find((c) => c.id === p.category_id)?.name_ar ?? "—"}</td>
              <td><Badge tone={p.regulatory_class === "prescription" || p.regulatory_class === "controlled" ? "warn" : "neutral"}>{REG_CLASS_LABEL[p.regulatory_class]}</Badge></td>
              <td>{p.pharmacies?.name_ar ?? "الإدارة"}</td>
              <td>
                {isSuper && (
                  <div className="flex gap-3 text-sm">
                    <button onClick={() => setForm({ id: p.id, f: toForm(p) })} className="text-brand">تعديل</button>
                    {p.status !== "approved" && <button onClick={() => setStatus(p, "approved")} className="text-ok">اعتماد</button>}
                    {p.status !== "rejected" && <button onClick={() => setStatus(p, "rejected")} className="text-danger">رفض</button>}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

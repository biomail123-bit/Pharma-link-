"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { cairoDate } from "@/lib/dates";
import { dateOnly, errText } from "@/lib/format";
import { PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

type Promo = { id: string; title_ar: string; offer_text: string | null; discount_percent: number | null; status: string; compliance_reviewed: boolean; compliance_note: string | null; starts_at: string; ends_at: string; is_sponsored: boolean; products: { name_ar: string } | null };
const ST: Record<string, [string, "neutral" | "info" | "ok" | "danger" | "warn"]> = {
  draft: ["بانتظار مراجعة الإدارة", "warn"], approved: ["معتمد", "info"], active: ["نشط", "ok"], ended: ["منتهي", "neutral"], rejected: ["مرفوض", "danger"],
};

export default function PharmacyOffers() {
  const { ph, isManager } = usePharmacy();
  const [open, setOpen] = useState(false);
  const promos = useLoad(async () => must(await supabase().from("promotions").select("id, title_ar, offer_text, discount_percent, status, compliance_reviewed, compliance_note, starts_at, ends_at, is_sponsored, products(name_ar)").eq("pharmacy_id", ph.id).order("created_at", { ascending: false })) as unknown as Promo[], [ph.id]);
  const inv = useLoad(async () => must(await supabase().from("pharmacy_inventory").select("product_id, products!inner(name_ar, regulatory_class, status)").eq("pharmacy_id", ph.id).eq("products.status", "approved").not("products.regulatory_class", "in", "(prescription,controlled)")) as unknown as { product_id: string; products: { name_ar: string } }[], [ph.id]);
  const [f, setF] = useState(() => ({ title: "", product: "", discount: "", text: "", from: cairoDate(), to: cairoDate(new Date(Date.now() + 14 * 864e5)) }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const create = async () => {
    if (f.title.trim().length < 3) return setErr("اكتب عنوان العرض");
    const d = f.discount === "" ? null : Number(f.discount);
    if (d !== null && !(d > 0 && d <= 90)) return setErr("نسبة الخصم بين 1 و 90");
    if (d !== null && !f.product) return setErr("الخصم يكون على منتج محدد");
    if (f.to < f.from) return setErr("تاريخ النهاية قبل البداية");
    setBusy(true); setErr(null);
    const { data: u } = await supabase().auth.getUser();
    const { error } = await supabase().from("promotions").insert({
      type: f.product ? "featured_product" : "sponsored_pharmacy", title_ar: f.title.trim(), offer_text: f.text.trim() || null, discount_percent: d,
      pharmacy_id: ph.id, product_id: f.product || null, starts_at: `${f.from}T00:00:00+02:00`, ends_at: `${f.to}T23:59:59+02:00`,
      status: "draft", compliance_reviewed: false, is_sponsored: false, created_by: u.user!.id,
    });
    setBusy(false);
    if (error) return setErr(errText(error));
    setOpen(false); setF({ ...f, title: "", product: "", discount: "", text: "" }); promos.reload();
  };

  return (
    <>
      <PageHead title="العروض" sub="اقترح عروضًا على منتجاتك. كل عرض يراجعه فريق المنصة قبل ظهوره للعملاء. لا عروض على أدوية الروشتة." action={isManager && <Button onClick={() => setOpen(!open)}>+ عرض جديد</Button>} />
      {open && (
        <Card className="grid gap-3 md:grid-cols-3">
          <Field label="عنوان العرض" id="t"><input id="t" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputCls} placeholder="خصم 10% على …" /></Field>
          <Field label="المنتج (اختياري)" id="p">
            <select id="p" value={f.product} onChange={(e) => setF({ ...f, product: e.target.value })} className={inputCls}>
              <option value="">عرض عام على الصيدلية</option>
              {inv.data?.map((i) => <option key={i.product_id} value={i.product_id}>{i.products.name_ar}</option>)}
            </select>
          </Field>
          <Field label="نسبة الخصم % (اختياري)" id="d"><input id="d" type="number" min="1" max="90" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} className={inputCls} /></Field>
          <Field label="تفاصيل العرض" id="x"><input id="x" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} className={inputCls} placeholder="مثال: توصيل مجاني فوق 300 ج.م" /></Field>
          <Field label="من" id="fr"><input id="fr" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className={inputCls} /></Field>
          <Field label="إلى" id="to"><input id="to" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className={inputCls} /></Field>
          {err && <div className="md:col-span-3"><ErrorBox>{err}</ErrorBox></div>}
          <div className="flex gap-2 md:col-span-3"><Button busy={busy} onClick={create}>إرسال للمراجعة</Button><Button variant="secondary" onClick={() => setOpen(false)}>إلغاء</Button></div>
        </Card>
      )}
      {promos.loading && <Loading />}
      {promos.error && <ErrorBox onRetry={promos.reload}>{promos.error}</ErrorBox>}
      {promos.data?.length === 0 && <Empty title="لا توجد عروض" body="العروض تظهر للعملاء في تبويب العروض بعد اعتمادها." />}
      {!!promos.data?.length && (
        <Table head={["العرض", "المنتج", "الخصم", "المدة", "الحالة", ""]}>
          {promos.data.map((p) => (
            <tr key={p.id}>
              <td><p className="font-semibold">{p.title_ar}</p>{p.offer_text && <p className="text-xs text-muted">{p.offer_text}</p>}{p.is_sponsored && <Badge>إعلان ممول</Badge>}</td>
              <td>{p.products?.name_ar ?? "—"}</td>
              <td>{p.discount_percent ? `${Number(p.discount_percent)}%` : "—"}</td>
              <td className="text-xs">{dateOnly(p.starts_at)} – {dateOnly(p.ends_at)}</td>
              <td><Badge tone={ST[p.status]?.[1]}>{ST[p.status]?.[0] ?? p.status}</Badge>{p.compliance_note && <p className="text-xs text-muted">{p.compliance_note}</p>}</td>
              <td>{p.status === "draft" && isManager && <button onClick={async () => { await supabase().from("promotions").delete().eq("id", p.id); promos.reload(); }} className="text-sm text-danger">حذف</button>}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { cairoDate } from "@/lib/dates";
import { dateOnly, errText } from "@/lib/format";
import { Chips, PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, Field, ErrorBox, Loading, inputCls } from "@/components/ui";

type Pr = { id: string; type: string; title_ar: string; offer_text: string | null; discount_percent: number | null; status: string; compliance_reviewed: boolean; compliance_note: string | null; starts_at: string; ends_at: string; is_sponsored: boolean; pharmacy_id: string | null; pharmacies: { name_ar: string } | null; products: { name_ar: string; regulatory_class: string } | null };
const L: Record<string, [string, "warn" | "info" | "ok" | "neutral" | "danger"]> = { draft: ["بانتظار المراجعة", "warn"], approved: ["معتمد (لم يبدأ)", "info"], active: ["نشط", "ok"], ended: ["منتهي", "neutral"], rejected: ["مرفوض", "danger"] };

export default function AdminPromotions() {
  const { isSuper, userId } = useAdmin();
  const [st, setSt] = useState<"draft" | "active" | "all">("draft");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(() => ({ title: "", text: "", pharmacy: "", sponsored: true, from: cairoDate(), to: cairoDate(new Date(Date.now() + 30 * 864e5)) }));
  const phs = useLoad(async () => must(await supabase().from("pharmacies").select("id, name_ar").eq("status", "active").order("name_ar")) as { id: string; name_ar: string }[], []);
  const list = useLoad(async () => {
    let x = supabase().from("promotions").select("id, type, title_ar, offer_text, discount_percent, status, compliance_reviewed, compliance_note, starts_at, ends_at, is_sponsored, pharmacy_id, pharmacies(name_ar), products(name_ar, regulatory_class)");
    if (st !== "all") x = x.eq("status", st);
    return must(await x.order("created_at", { ascending: false }).limit(200)) as unknown as Pr[];
  }, [st]);

  const act = async (p: Pr, patch: Record<string, unknown>) => {
    const { error } = await supabase().from("promotions").update({ compliance_note: (notes[p.id] ?? p.compliance_note ?? "").trim() || null, ...patch }).eq("id", p.id);
    if (error) return setErr(errText(error));
    list.reload();
  };
  const create = async () => {
    if (f.title.trim().length < 3) return setErr("اكتب العنوان");
    const { error } = await supabase().from("promotions").insert({ type: f.pharmacy ? "sponsored_pharmacy" : "banner", title_ar: f.title.trim(), offer_text: f.text.trim() || null, pharmacy_id: f.pharmacy || null, is_sponsored: f.sponsored, status: "active", compliance_reviewed: true, starts_at: `${f.from}T00:00:00+02:00`, ends_at: `${f.to}T23:59:59+02:00`, created_by: userId });
    if (error) return setErr(errText(error));
    setOpen(false); list.reload();
  };

  return (
    <>
      <PageHead title="العروض والإعلانات" sub="راجع كل عرض قبل نشره. لا عروض على أدوية الروشتة أو الأدوية المراقبة، وأي ظهور مدفوع يُعلَّم «إعلان ممول» ولا يؤثر على ترتيب المقارنة." action={isSuper && <Button onClick={() => setOpen(!open)}>+ إعلان ممول / بانر</Button>} />
      {open && (
        <Card className="grid gap-3 md:grid-cols-3">
          <Field label="العنوان" id="t"><input id="t" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputCls} /></Field>
          <Field label="التفاصيل" id="x"><input id="x" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} className={inputCls} /></Field>
          <Field label="الصيدلية (اختياري)" id="p"><select id="p" value={f.pharmacy} onChange={(e) => setF({ ...f, pharmacy: e.target.value })} className={inputCls}><option value="">إعلان عام للمنصة</option>{phs.data?.map((p) => <option key={p.id} value={p.id}>{p.name_ar}</option>)}</select></Field>
          <Field label="من" id="fr"><input id="fr" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className={inputCls} /></Field>
          <Field label="إلى" id="to"><input id="to" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className={inputCls} /></Field>
          <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={f.sponsored} onChange={(e) => setF({ ...f, sponsored: e.target.checked })} /> مدفوع (يظهر «إعلان ممول»)</label>
          <div className="flex gap-2 md:col-span-3"><Button onClick={create}>نشر</Button><Button variant="secondary" onClick={() => setOpen(false)}>إلغاء</Button></div>
        </Card>
      )}
      <Chips label="الحالة" value={st} onChange={setSt} options={[["draft", "بانتظار المراجعة"], ["active", "نشطة"], ["all", "الكل"]]} />
      {err && <ErrorBox>{err}</ErrorBox>}
      {list.loading && <Loading />}
      {!!list.data?.length && (
        <Table head={["العرض", "الصيدلية / المنتج", "المدة", "الحالة", "ملاحظة المراجعة", ""]} minWidth={1000}>
          {list.data.map((p) => (
            <tr key={p.id}>
              <td><p className="font-semibold">{p.title_ar}</p>{p.offer_text && <p className="text-xs text-muted">{p.offer_text}</p>}{p.discount_percent && <Badge tone="brand">-{Number(p.discount_percent)}%</Badge>} {p.is_sponsored && <Badge>إعلان ممول</Badge>}</td>
              <td>{p.pharmacies?.name_ar ?? "المنصة"}<p className="text-xs text-muted">{p.products?.name_ar}</p></td>
              <td className="text-xs">{dateOnly(p.starts_at)} – {dateOnly(p.ends_at)}</td>
              <td><Badge tone={L[p.status]?.[1]}>{L[p.status]?.[0]}</Badge></td>
              <td><input aria-label="ملاحظة" value={notes[p.id] ?? p.compliance_note ?? ""} onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })} className="w-40 rounded-lg border border-[#cfd9d5] px-2 py-1 text-sm" /></td>
              <td>
                {isSuper && (
                  <div className="flex flex-wrap gap-2 text-sm">
                    {p.status === "draft" && <button onClick={() => act(p, { status: "active", compliance_reviewed: true })} className="text-ok">اعتماد ونشر</button>}
                    {p.status === "draft" && <button onClick={() => act(p, { status: "rejected" })} className="text-danger">رفض</button>}
                    {p.status === "active" && <button onClick={() => act(p, { status: "ended" })} className="text-danger">إيقاف</button>}
                    {p.status !== "rejected" && <button onClick={() => act(p, { is_sponsored: !p.is_sponsored })} className="text-brand">{p.is_sponsored ? "إلغاء «ممول»" : "تعليم كممول"}</button>}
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

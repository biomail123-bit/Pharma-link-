"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { cairoDate } from "@/lib/dates";
import { dateOnly, egp, errText } from "@/lib/format";
import { Chips, Kpi, PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

type Plan = { id: number; code: string; name_ar: string; price_monthly: number; trial_days: number; max_products: number | null; is_active: boolean };
type Sub = { id: string; pharmacy_id: string; plan_id: number; status: string; price_monthly: number; trial_ends_at: string | null; current_period_start: string | null; current_period_end: string; notes: string | null; pharmacies: { name_ar: string } | null };
const L: Record<string, [string, "ok" | "info" | "danger" | "neutral" | "warn"]> = { trial: ["تجربة", "info"], active: ["مدفوع", "ok"], past_due: ["متأخر", "danger"], expired: ["منتهي", "neutral"], cancelled: ["ملغي", "neutral"] };
const addMonth = (d: string) => { const x = new Date(d + "T12:00:00Z"); x.setUTCMonth(x.getUTCMonth() + 1); return x.toISOString().slice(0, 10); };

export default function Subscriptions() {
  const { isSuper, userId } = useAdmin();
  const [st, setSt] = useState<"all" | "trial" | "active" | "past_due" | "expired">("all");
  const [pay, setPay] = useState<{ sub: Sub; amount: string; method: string; reference: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const d = useLoad(async () => {
    const sb = supabase();
    const [p, s, pays] = await Promise.all([
      sb.from("subscription_plans").select("id, code, name_ar, price_monthly, trial_days, max_products, is_active").order("price_monthly"),
      sb.from("pharmacy_subscriptions").select("id, pharmacy_id, plan_id, status, price_monthly, trial_ends_at, current_period_start, current_period_end, notes, pharmacies(name_ar)").order("current_period_end"),
      sb.from("subscription_payments").select("id, amount, method, reference, paid_at, period_start, period_end, pharmacies(name_ar)").order("created_at", { ascending: false }).limit(20),
    ]);
    return { plans: must(p) as Plan[], subs: must(s) as unknown as Sub[], pays: must(pays) as unknown as { id: string; amount: number; method: string | null; reference: string | null; paid_at: string | null; period_start: string; period_end: string; pharmacies: { name_ar: string } | null }[] };
  }, []);

  const changePlan = async (s: Sub, planId: number) => {
    const plan = d.data!.plans.find((p) => p.id === planId)!;
    const { error } = await supabase().from("pharmacy_subscriptions").update({ plan_id: planId, price_monthly: plan.price_monthly }).eq("id", s.id);
    if (error) return setMsg({ ok: false, text: errText(error) });
    d.reload();
  };
  const recordPayment = async () => {
    if (!pay || !(Number(pay.amount) > 0)) return;
    const s = pay.sub;
    const start = s.status === "active" && s.current_period_end >= cairoDate() ? s.current_period_end : cairoDate();
    const end = addMonth(start);
    const sb = supabase();
    const { error } = await sb.from("subscription_payments").insert({ subscription_id: s.id, pharmacy_id: s.pharmacy_id, amount: Number(pay.amount), period_start: start, period_end: end, status: "paid", method: pay.method, reference: pay.reference.trim() || null, paid_at: new Date().toISOString(), recorded_by: userId });
    if (error) return setMsg({ ok: false, text: errText(error) });
    const { error: e2 } = await sb.from("pharmacy_subscriptions").update({ status: "active", current_period_start: start, current_period_end: end }).eq("id", s.id);
    if (e2) return setMsg({ ok: false, text: errText(e2) });
    setPay(null); setMsg({ ok: true, text: `تم تسجيل الدفعة وتمديد الاشتراك حتى ${end}` }); d.reload();
  };
  const refresh = async () => {
    const { data, error } = await supabase().rpc("refresh_subscription_statuses");
    if (error) return setMsg({ ok: false, text: errText(error) });
    setMsg({ ok: true, text: `تم تحديث ${data} اشتراك` }); d.reload();
  };
  const savePlan = async (p: Plan, price: string) => {
    const { error } = await supabase().from("subscription_plans").update({ price_monthly: Number(price) }).eq("id", p.id);
    if (error) return setMsg({ ok: false, text: errText(error) });
    d.reload();
  };

  if (d.loading && !d.data) return <Loading />;
  if (d.error || !d.data) return <ErrorBox onRetry={d.reload}>{d.error}</ErrorBox>;
  const { plans, subs, pays } = d.data;
  const shown = subs.filter((s) => st === "all" || s.status === st);
  const mrr = subs.filter((s) => s.status === "active").reduce((a, s) => a + Number(s.price_monthly), 0);
  return (
    <>
      <PageHead title="الاشتراكات" sub="التحصيل يدوي (إنستاباي / محفظة / كاش / تحويل). سجّل كل دفعة هنا ليتجدد الاشتراك شهرًا." action={isSuper && <Button variant="secondary" onClick={refresh}>تحديث الحالات (انتهاء التجربة / التأخير)</Button>} />
      {msg && <p role="status" className={msg.ok ? "rounded-xl bg-ok-soft p-3 text-sm text-ok" : "rounded-xl bg-danger-soft p-3 text-sm text-danger"}>{msg.text}</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="الإيراد الشهري المتكرر" value={egp(mrr)} />
        <Kpi label="مدفوع" value={subs.filter((s) => s.status === "active").length} tone="ok" />
        <Kpi label="تجربة" value={subs.filter((s) => s.status === "trial").length} />
        <Kpi label="متأخر" value={subs.filter((s) => s.status === "past_due").length} tone="danger" />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {plans.map((p) => (
          <Card key={p.id} className="flex flex-col gap-1">
            <p className="font-bold">{p.name_ar}</p>
            <p className="num text-2xl font-bold text-brand">{egp(p.price_monthly)} <span className="text-xs font-normal text-muted">/ شهر</span></p>
            <p className="text-xs text-muted">تجربة {p.trial_days} يوم{p.max_products && ` · حتى ${p.max_products} منتج`}</p>
            {isSuper && <form onSubmit={(e) => { e.preventDefault(); savePlan(p, (e.currentTarget.elements.namedItem("price") as HTMLInputElement).value); }} className="mt-1 flex gap-1"><input name="price" aria-label="السعر الجديد" type="number" defaultValue={p.price_monthly} className="w-24 rounded-lg border border-[#cfd9d5] px-2 py-1" /><button className="text-sm text-brand">تحديث السعر</button></form>}
          </Card>
        ))}
      </div>
      {pay && (
        <Card className="grid gap-3 md:grid-cols-4">
          <p className="font-bold md:col-span-4">تسجيل دفعة: {pay.sub.pharmacies?.name_ar}</p>
          <Field label="المبلغ" id="am"><input id="am" type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} className={inputCls} /></Field>
          <Field label="الطريقة" id="me"><select id="me" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} className={inputCls}><option value="instapay">إنستاباي</option><option value="wallet">محفظة</option><option value="cash">كاش</option><option value="bank">تحويل بنكي</option></select></Field>
          <Field label="المرجع" id="rf"><input id="rf" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} className={inputCls} /></Field>
          <div className="flex items-end gap-2"><Button onClick={recordPayment}>تسجيل</Button><Button variant="secondary" onClick={() => setPay(null)}>إلغاء</Button></div>
        </Card>
      )}
      <Chips label="الحالة" value={st} onChange={setSt} options={[["all", "الكل"], ["active", "مدفوع"], ["trial", "تجربة"], ["past_due", "متأخر"], ["expired", "منتهي"]]} />
      <Table head={["الصيدلية", "الباقة", "الحالة", "بداية الفترة", "نهاية الفترة", ""]} minWidth={860}>
        {shown.map((s) => (
          <tr key={s.id}>
            <td className="font-semibold">{s.pharmacies?.name_ar}</td>
            <td>{isSuper ? <select aria-label="الباقة" value={s.plan_id} onChange={(e) => changePlan(s, Number(e.target.value))} className="rounded-lg border border-[#cfd9d5] px-2 py-1">{plans.map((p) => <option key={p.id} value={p.id}>{p.name_ar} · {Number(p.price_monthly)}</option>)}</select> : plans.find((p) => p.id === s.plan_id)?.name_ar}</td>
            <td><Badge tone={L[s.status]?.[1]}>{L[s.status]?.[0] ?? s.status}</Badge></td>
            <td>{dateOnly(s.current_period_start)}</td>
            <td>{dateOnly(s.current_period_end)}</td>
            <td>{isSuper && <button onClick={() => setPay({ sub: s, amount: String(s.price_monthly), method: "instapay", reference: "" })} className="text-sm text-brand">تسجيل دفعة</button>}</td>
          </tr>
        ))}
      </Table>
      <h3 className="font-bold">آخر الدفعات</h3>
      <Table head={["الصيدلية", "المبلغ", "الطريقة", "المرجع", "الفترة", "التاريخ"]} minWidth={720}>
        {pays.map((p) => <tr key={p.id}><td>{p.pharmacies?.name_ar}</td><td className="num">{egp(p.amount)}</td><td>{p.method}</td><td>{p.reference ?? "—"}</td><td className="text-xs">{p.period_start} → {p.period_end}</td><td>{dateOnly(p.paid_at)}</td></tr>)}
      </Table>
    </>
  );
}

"use client";
import Link from "next/link";
import { useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAreas } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { cairoDate, daysAgo } from "@/lib/dates";
import { PHARMACY_STATUS_LABEL } from "@/lib/pharmacy";
import { PAYMENT_LABEL, dateOnly, egp, errText } from "@/lib/format";
import { Kpi, PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, ErrorBox, Field, Loading, Stars, cx, inputCls } from "@/components/ui";

type Ph = { id: string; name_ar: string; license_number: string | null; phone: string; whatsapp: string | null; email: string | null; address_line: string; area_id: number; status: string; status_reason: string | null; is_demo: boolean; approved_at: string | null; created_at: string; pickup_enabled: boolean; delivery_enabled: boolean; delivery_fee: number; payment_methods: string[] };

export default function AdminPharmacy() {
  const { id } = useParams<{ id: string }>();
  const { isSuper } = useAdmin();
  const { areas } = useAreas();
  const [reason, setReason] = useState("");
  const [edit, setEdit] = useState<{ license_number: string; area_id: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const d = useLoad(async () => {
    const sb = supabase();
    const [p, staff, sub, rep] = await Promise.all([
      sb.from("pharmacies").select("id, name_ar, license_number, phone, whatsapp, email, address_line, area_id, status, status_reason, is_demo, approved_at, created_at, pickup_enabled, delivery_enabled, delivery_fee, payment_methods").eq("id", id).single(),
      sb.from("pharmacy_staff").select("user_id, role, is_active, profiles(full_name, email, phone)").eq("pharmacy_id", id),
      sb.from("pharmacy_subscriptions").select("id, status, price_monthly, current_period_end, trial_ends_at, subscription_plans(name_ar)").eq("pharmacy_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      sb.rpc("pharmacy_report", { p_pharmacy: id, p_from: daysAgo(29), p_to: cairoDate() }),
    ]);
    return {
      p: must(p) as Ph,
      staff: must(staff) as unknown as { user_id: string; role: string; is_active: boolean; profiles: { full_name: string | null; email: string | null; phone: string | null } | null }[],
      sub: must(sub) as unknown as { status: string; price_monthly: number; current_period_end: string; subscription_plans: { name_ar: string } | null } | null,
      rep: must(rep) as { total: number; completed: number; rejected: number; avg_response_min: number | null; inventory_total: number; inventory_stale: number; rating_avg: number; rating_count: number; recent_reviews: { rating: number; comment: string | null }[] },
    };
  }, [id]);

  const setStatus = async (s: string) => {
    setBusy(s); setErr(null);
    const { error } = await supabase().rpc("admin_set_pharmacy_status", { p_pharmacy: id, p_status: s, p_reason: reason.trim() || null });
    setBusy(null);
    if (error) return setErr(errText(error));
    setReason(""); d.reload();
  };
  const saveEdit = async () => {
    if (!edit) return;
    setBusy("edit");
    const { error } = await supabase().from("pharmacies").update({ license_number: edit.license_number.trim(), area_id: Number(edit.area_id) }).eq("id", id);
    setBusy(null);
    if (error) return setErr(errText(error));
    setEdit(null); d.reload();
  };

  if (d.loading && !d.data) return <Loading />;
  if (d.error || !d.data) return <ErrorBox onRetry={d.reload}>{d.error}</ErrorBox>;
  const { p, staff, sub, rep } = d.data;
  const area = areas?.find((a) => a.id === p.area_id);
  return (
    <>
      <PageHead title={p.name_ar} sub={<>سجلت {dateOnly(p.created_at)}{p.approved_at && ` · فُعّلت ${dateOnly(p.approved_at)}`}</>} action={<div className="flex items-center gap-2"><Badge tone={p.status === "active" ? "ok" : p.status === "pending" ? "warn" : "danger"}>{PHARMACY_STATUS_LABEL[p.status]}</Badge><Link href="/admin/pharmacies" className="text-sm text-brand">كل الصيدليات</Link></div>} />
      {p.status_reason && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">السبب: {p.status_reason}</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="طلبات 30 يوم" value={rep.total} />
        <Kpi label="تم التسليم" value={rep.completed} tone="ok" />
        <Kpi label="مرفوض" value={rep.rejected} tone={rep.rejected ? "danger" : undefined} />
        <Kpi label="متوسط الرد" value={rep.avg_response_min != null ? `${rep.avg_response_min} د` : "—"} />
        <Kpi label="المخزون" value={rep.inventory_total} sub={`${rep.inventory_stale} قديم`} tone={rep.inventory_stale ? "warn" : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-1 text-sm">
          <h3 className="mb-1 font-bold">البيانات</h3>
          {edit ? (
            <div className="grid gap-2 md:grid-cols-2">
              <Field label="رقم الترخيص" id="l"><input id="l" value={edit.license_number} onChange={(e) => setEdit({ ...edit, license_number: e.target.value })} className={inputCls} /></Field>
              <Field label="المنطقة" id="ar"><select id="ar" value={edit.area_id} onChange={(e) => setEdit({ ...edit, area_id: e.target.value })} className={inputCls}>{areas?.map((a) => <option key={a.id} value={a.id}>{a.name} – {a.city}</option>)}</select></Field>
              <div className="flex gap-2"><Button busy={busy === "edit"} onClick={saveEdit} className="py-2">حفظ</Button><Button variant="secondary" className="py-2" onClick={() => setEdit(null)}>إلغاء</Button></div>
            </div>
          ) : (
            <>
              <p>الترخيص: <b>{p.license_number ?? "—"}</b> {isSuper && <button onClick={() => setEdit({ license_number: p.license_number ?? "", area_id: String(p.area_id) })} className="text-brand">تعديل الترخيص/المنطقة</button>}</p>
              <p>المنطقة: {area ? `${area.name}، ${area.city}` : p.area_id}</p>
            </>
          )}
          <p>العنوان: {p.address_line}</p>
          <p>الهاتف: <span dir="ltr">{p.phone}</span>{p.whatsapp && <> · واتساب <span dir="ltr">{p.whatsapp}</span></>}</p>
          {p.email && <p>البريد: {p.email}</p>}
          <p>الاستلام: {p.pickup_enabled ? "نعم" : "لا"} · التوصيل: {p.delivery_enabled ? `نعم (${egp(p.delivery_fee)})` : "لا"}</p>
          <p>الدفع: {p.payment_methods.map((m) => PAYMENT_LABEL[m]).join("، ")}</p>
          {p.is_demo && <Badge className="self-start">صيدلية تجريبية</Badge>}
        </Card>
        <Card className="flex flex-col gap-3">
          <h3 className="font-bold">الحالة</h3>
          {isSuper ? (
            <>
              <input aria-label="السبب" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب (مطلوب للإيقاف أو الرفض، يظهر للصيدلية)" className={inputCls} />
              {err && <ErrorBox>{err}</ErrorBox>}
              <div className="flex flex-wrap gap-2">
                {p.status !== "active" && <Button busy={busy === "active"} onClick={() => setStatus("active")}>{p.status === "pending" ? "اعتماد وتفعيل" : "إعادة تفعيل"}</Button>}
                {p.status === "active" && <Button variant="danger" busy={busy === "suspended"} onClick={() => setStatus("suspended")}>إيقاف</Button>}
                {p.status === "pending" && <Button variant="danger" busy={busy === "rejected"} onClick={() => setStatus("rejected")}>رفض الطلب</Button>}
              </div>
              <p className="text-xs text-muted">التفعيل الأول يبدأ تجربة مجانية على أرخص باقة. راجع الترخيص قبل الاعتماد.</p>
            </>
          ) : <p className="text-sm text-muted">تغيير الحالة لمدير المنصة فقط.</p>}
          <h3 className="mt-2 font-bold">الاشتراك</h3>
          {sub ? <p className="text-sm">{sub.subscription_plans?.name_ar} · {egp(sub.price_monthly)} · {sub.status} · حتى {dateOnly(sub.current_period_end)} <Link href="/admin/subscriptions" className="text-brand">إدارة</Link></p> : <p className="text-sm text-muted">لا يوجد اشتراك بعد</p>}
        </Card>
      </div>
      <h3 className="font-bold">الموظفون</h3>
      <Table head={["الاسم", "البريد / الهاتف", "الدور", "الحالة"]} minWidth={520}>
        {staff.map((s) => (
          <tr key={s.user_id}><td>{s.profiles?.full_name ?? "—"}</td><td dir="ltr" className="text-right">{s.profiles?.email ?? s.profiles?.phone}</td><td>{s.role}</td><td className={cx(!s.is_active && "text-muted")}>{s.is_active ? "نشط" : "موقوف"}</td></tr>
        ))}
      </Table>
      <Card>
        <h3 className="mb-2 font-bold">آخر التقييمات {rep.rating_count > 0 && <span className="text-sm font-normal text-muted">({Number(rep.rating_avg).toFixed(1)} من {rep.rating_count})</span>}</h3>
        {rep.recent_reviews.length === 0 ? <p className="text-sm text-muted">لا توجد تقييمات.</p> : rep.recent_reviews.map((r, i) => <p key={i} className="flex items-center gap-2 text-sm"><Stars value={r.rating} /> {r.comment}</p>)}
      </Card>
    </>
  );
}

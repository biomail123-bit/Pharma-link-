"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useAreas } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { ACTIVE_STATUSES, PAYMENT_LABEL, STATUS_LABEL, STATUS_TONE, dateTime, egp, errText, type OrderStatus } from "@/lib/format";
import { PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Empty, ErrorBox, Loading, inputCls } from "@/components/ui";

type Row = { id: string; order_number: string; status: OrderStatus; fulfillment: string; customer_name: string; total_estimated: number; total_confirmed: number | null; payment_method: string; created_at: string; area_id: number | null; rejection_reason: string | null; cancellation_reason: string | null; pharmacies: { name_ar: string } | null };

export default function AdminOrders() {
  const { isSuper } = useAdmin();
  const { areas } = useAreas();
  const [f, setF] = useState({ pharmacy: "", area: "", status: "", type: "", from: "", to: "" });
  const [cancel, setCancel] = useState<{ id: string; reason: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const phs = useLoad(async () => must(await supabase().from("pharmacies").select("id, name_ar").order("name_ar")) as { id: string; name_ar: string }[], []);
  const list = useLoad(async () => {
    let x = supabase().from("orders").select("id, order_number, status, fulfillment, customer_name, total_estimated, total_confirmed, payment_method, created_at, area_id, rejection_reason, cancellation_reason, pharmacies(name_ar)");
    if (f.pharmacy) x = x.eq("pharmacy_id", f.pharmacy);
    if (f.area) x = x.eq("area_id", Number(f.area));
    if (f.status === "active") x = x.in("status", ACTIVE_STATUSES); else if (f.status) x = x.eq("status", f.status);
    if (f.type) x = x.eq("fulfillment", f.type);
    if (f.from) x = x.gte("created_at", `${f.from}T00:00:00+02:00`);
    if (f.to) x = x.lte("created_at", `${f.to}T23:59:59+02:00`);
    return must(await x.order("created_at", { ascending: false }).limit(300)) as unknown as Row[];
  }, [f]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const sel = inputCls + " w-auto py-2";

  const doCancel = async () => {
    if (!cancel || cancel.reason.trim().length < 3) return;
    const { error } = await supabase().rpc("set_order_status", { p_order: cancel.id, p_status: "cancelled", p_note: cancel.reason.trim() });
    if (error) return setErr(errText(error));
    setCancel(null); list.reload();
  };

  return (
    <>
      <PageHead title="مراقبة الطلبات" sub="كل طلبات الشبكة. الإدارة تستطيع إلغاء طلب جارٍ مع ذكر السبب فقط، ولا تغير أي حالة أخرى." />
      <div className="flex flex-wrap gap-2">
        <select aria-label="الصيدلية" value={f.pharmacy} onChange={set("pharmacy")} className={sel}><option value="">كل الصيدليات</option>{phs.data?.map((p) => <option key={p.id} value={p.id}>{p.name_ar}</option>)}</select>
        <select aria-label="المنطقة" value={f.area} onChange={set("area")} className={sel}><option value="">كل المناطق</option>{areas?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select aria-label="الحالة" value={f.status} onChange={set("status")} className={sel}><option value="">كل الحالات</option><option value="active">جارية</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="النوع" value={f.type} onChange={set("type")} className={sel}><option value="">توصيل واستلام</option><option value="delivery">توصيل</option><option value="pickup">استلام</option></select>
        <input aria-label="من" type="date" value={f.from} onChange={set("from")} className={sel} />
        <input aria-label="إلى" type="date" value={f.to} onChange={set("to")} className={sel} />
      </div>
      {err && <ErrorBox>{err}</ErrorBox>}
      {list.loading && <Loading />}
      {list.error && <ErrorBox onRetry={list.reload}>{list.error}</ErrorBox>}
      {list.data?.length === 0 && <Empty title="لا توجد طلبات مطابقة" />}
      {!!list.data?.length && (
        <Table head={["الطلب", "العميل", "الصيدلية", "المنطقة", "النوع", "الدفع", "الإجمالي", "الحالة", "الوقت", ""]} minWidth={1100}>
          {list.data.map((o) => (
            <tr key={o.id}>
              <td className="font-semibold">{o.order_number}</td>
              <td>{o.customer_name}</td>
              <td>{o.pharmacies?.name_ar}</td>
              <td>{areas?.find((a) => a.id === o.area_id)?.name ?? "—"}</td>
              <td>{o.fulfillment === "delivery" ? "توصيل" : "استلام"}</td>
              <td>{PAYMENT_LABEL[o.payment_method]}</td>
              <td className="num">{egp(o.total_confirmed ?? o.total_estimated)}</td>
              <td><Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>{(o.rejection_reason || o.cancellation_reason) && <p className="text-xs text-muted">{o.rejection_reason ?? o.cancellation_reason}</p>}</td>
              <td className="text-xs">{dateTime(o.created_at)}</td>
              <td>
                {isSuper && ACTIVE_STATUSES.includes(o.status) && (cancel?.id === o.id ? (
                  <div className="flex gap-1"><input aria-label="سبب الإلغاء" autoFocus value={cancel.reason} onChange={(e) => setCancel({ ...cancel, reason: e.target.value })} placeholder="السبب" className="w-32 rounded-lg border border-[#cfd9d5] px-2 py-1" /><Button variant="danger" className="px-2 py-1 text-xs" onClick={doCancel}>إلغاء</Button></div>
                ) : <button onClick={() => setCancel({ id: o.id, reason: "" })} className="text-xs text-danger">إلغاء الطلب</button>)}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import {
  DELIVERY_METHOD_LABEL, PAYMENT_LABEL, PAYMENT_STATUS_LABEL, REG_CLASS_LABEL, STATUS_LABEL, STATUS_TONE,
  dateTime, egp, errText, productLabel, timeAgo, type OrderStatus,
} from "@/lib/format";
import { addressText } from "@/components/address-form";
import { PageHead } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, cx, inputCls } from "@/components/ui";

type Order = {
  id: string; order_number: string; status: OrderStatus; fulfillment: "delivery" | "pickup"; customer_name: string; customer_phone: string;
  delivery_address: Record<string, string | null> | null; subtotal_estimated: number; subtotal_confirmed: number | null; delivery_fee: number;
  total_estimated: number; total_confirmed: number | null; delivery_method: string | null; customer_note: string | null; pharmacy_note: string | null;
  rejection_reason: string | null; cancellation_reason: string | null; created_at: string; payment_method: string; payment_status: string; payment_reference: string | null;
};
type Item = { id: string; product_snapshot: Record<string, string | number | null>; quantity: number; unit_price_estimated: number; unit_price_confirmed: number | null; is_available_confirmed: boolean | null; inventory_updated_at: string | null };
type Hist = { id: number; to_status: OrderStatus; actor_role: string; note: string | null; created_at: string };

const REJECT_REASONS = ["المنتجات غير متوفرة", "خارج نطاق التوصيل", "الصيدلية مغلقة الآن", "يحتاج روشتة ولم يتم التأكيد", "سبب آخر"];
const NEXT: Record<string, { to: OrderStatus; label: string }[]> = {
  accepted: [{ to: "preparing", label: "بدء التجهيز" }],
  preparing_pickup: [{ to: "ready_for_pickup", label: "جاهز للاستلام" }],
  preparing_delivery: [{ to: "out_for_delivery", label: "خرج للتوصيل" }],
  ready_for_pickup: [{ to: "delivered", label: "تم التسليم للعميل" }],
  out_for_delivery: [{ to: "delivered", label: "تم التسليم للعميل" }],
};

export default function PharmacyOrder() {
  const { id } = useParams<{ id: string }>();
  const { ph } = usePharmacy();
  const [confirm, setConfirm] = useState<Record<string, { ok: boolean; price: string }>>({});
  const [note, setNote] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const [reasonText, setReasonText] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [method, setMethod] = useState("own_staff");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const data = useLoad(async () => {
    const sb = supabase();
    const [o, it, h] = await Promise.all([
      sb.from("orders").select("*").eq("id", id).eq("pharmacy_id", ph.id).maybeSingle(),
      sb.from("order_items").select("id, product_snapshot, quantity, unit_price_estimated, unit_price_confirmed, is_available_confirmed, inventory_updated_at").eq("order_id", id),
      sb.from("order_status_history").select("id, to_status, actor_role, note, created_at").eq("order_id", id).order("created_at"),
    ]);
    return { order: must(o) as Order | null, items: must(it) as Item[], hist: must(h) as Hist[] };
  }, [id, ph.id]);

  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(`ph-order-${id}`).on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` }, () => data.reload()).subscribe();
    return () => { sb.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const setStatus = async (key: string, status: OrderStatus, extra: Record<string, unknown> = {}) => {
    setBusy(key); setErr(null);
    const { error } = await supabase().rpc("set_order_status", { p_order: id, p_status: status, p_note: null, ...extra });
    setBusy(null);
    if (error) return setErr(errText(error)), false;
    data.reload();
    return true;
  };

  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorBox onRetry={data.reload}>{data.error}</ErrorBox>;
  const o = data.data?.order;
  if (!o) return <Empty title="الطلب غير موجود" />;
  const { items, hist } = data.data!;
  const c = (i: Item) => confirm[i.id] ?? { ok: true, price: String(i.unit_price_estimated) };
  const confirmedSubtotal = items.reduce((s, i) => (c(i).ok ? s + Number(c(i).price || 0) * i.quantity : s), 0);
  const anyAvailable = items.some((i) => c(i).ok);
  const pricesValid = items.every((i) => !c(i).ok || Number(c(i).price) > 0);
  const nextKey = o.status === "preparing" ? `preparing_${o.fulfillment}` : o.status;
  const canCancel = ["accepted", "preparing", "ready_for_pickup", "out_for_delivery"].includes(o.status);

  return (
    <>
      <PageHead
        title={`طلب ${o.order_number}`}
        sub={<>{dateTime(o.created_at)} · {timeAgo(o.created_at)}</>}
        action={<div className="flex items-center gap-2"><Badge tone={STATUS_TONE[o.status]} className="text-sm">{STATUS_LABEL[o.status]}</Badge><Link href="/pharmacy/orders" className="text-sm text-brand">رجوع للطلبات</Link></div>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card className="flex flex-col gap-3">
            <h3 className="font-bold">{o.status === "pending" ? "راجع كل منتج وأكد التوفر والسعر" : "المنتجات"}</h3>
            {items.map((i) => {
              const s = i.product_snapshot;
              const cc = c(i);
              return (
                <div key={i.id} className={cx("flex flex-wrap items-center gap-3 rounded-xl border p-3", o.status === "pending" && !cc.ok ? "border-danger/40 bg-danger-soft/40" : "border-line")}>
                  <div className="min-w-48 flex-1">
                    <p className="font-semibold">{i.quantity} × {String(s.name_ar)}</p>
                    <p className="text-xs text-muted">{productLabel(s as never)}{s.barcode ? ` · ${s.barcode}` : ""}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {s.regulatory_class === "prescription" && <Badge tone="warn">{REG_CLASS_LABEL.prescription}: اطلب الروشتة عند التسليم</Badge>}
                      {s.discount_percent && <Badge tone="brand">عرض -{Number(s.discount_percent)}%</Badge>}
                      {i.inventory_updated_at && <span className="text-[11px] text-muted">سعر مخزونك وقت الطلب حدّث {timeAgo(i.inventory_updated_at)}</span>}
                    </div>
                  </div>
                  {o.status === "pending" ? (
                    <div className="flex items-center gap-2">
                      <button onClick={() => setConfirm({ ...confirm, [i.id]: { ...cc, ok: !cc.ok } })} aria-pressed={cc.ok} className={cx("min-w-24 rounded-lg border px-3 py-2 text-sm", cc.ok ? "border-ok bg-ok-soft text-ok" : "border-danger bg-danger-soft text-danger")}>{cc.ok ? "متوفر" : "غير متوفر"}</button>
                      <label className="flex items-center gap-1 text-sm">
                        <span className="sr-only">سعر الوحدة</span>
                        <input type="number" min="0" step="0.25" disabled={!cc.ok} value={cc.price} onChange={(e) => setConfirm({ ...confirm, [i.id]: { ...cc, price: e.target.value } })} className="w-24 rounded-lg border border-[#cfd9d5] px-2 py-2 text-center disabled:opacity-40" />
                        <span className="text-muted">ج.م</span>
                      </label>
                    </div>
                  ) : (
                    <div className="text-left text-sm">
                      {i.is_available_confirmed === false ? <Badge tone="danger">غير متوفر</Badge> : <span className="num font-semibold">{egp((i.unit_price_confirmed ?? i.unit_price_estimated) * i.quantity)}</span>}
                    </div>
                  )}
                </div>
              );
            })}
            {o.status === "pending" && (
              <>
                <div className="flex justify-between text-sm"><span>إجمالي المنتجات بعد التأكيد</span><span className="num font-bold">{egp(confirmedSubtotal)}</span></div>
                <Field label="ملاحظة للعميل (اختياري)" id="pn"><input id="pn" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={inputCls} /></Field>
                {err && <ErrorBox>{err}</ErrorBox>}
                <div className="flex flex-wrap gap-2">
                  <Button busy={busy === "accept"} disabled={!anyAvailable || !pricesValid} onClick={() => setStatus("accept", "accepted", { p_note: note.trim() || null, p_items: items.map((i) => ({ id: i.id, is_available: c(i).ok, unit_price: c(i).ok ? Number(c(i).price) : Number(i.unit_price_estimated) })) })}>قبول الطلب وتأكيد الأسعار</Button>
                  <Button variant="danger" onClick={() => setRejectOpen(!rejectOpen)}>رفض الطلب</Button>
                </div>
                {!anyAvailable && <p className="text-sm text-danger">لا يمكن القبول وكل المنتجات غير متوفرة، ارفض الطلب ليظهر للعميل صيدليات بديلة.</p>}
                {rejectOpen && (
                  <div className="flex flex-col gap-2 rounded-xl bg-danger-soft/50 p-3">
                    <select aria-label="سبب الرفض" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls}>{REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
                    {reason === "سبب آخر" && <input aria-label="السبب" value={reasonText} onChange={(e) => setReasonText(e.target.value)} className={inputCls} placeholder="اكتب السبب" />}
                    <Button variant="danger" busy={busy === "reject"} onClick={() => setStatus("reject", "rejected", { p_note: reason === "سبب آخر" ? reasonText.trim() || null : reason })}>تأكيد الرفض</Button>
                  </div>
                )}
              </>
            )}
            {o.status !== "pending" && (
              <div className="flex flex-col gap-1 border-t border-line pt-2 text-sm">
                <div className="flex justify-between"><span>المنتجات</span><span className="num">{egp(o.subtotal_confirmed ?? o.subtotal_estimated)}</span></div>
                {o.fulfillment === "delivery" && <div className="flex justify-between"><span>التوصيل</span><span className="num">{egp(o.delivery_fee)}</span></div>}
                <div className="flex justify-between font-bold"><span>الإجمالي</span><span className="num">{egp(o.total_confirmed ?? o.total_estimated)}</span></div>
              </div>
            )}
          </Card>

          {o.status !== "pending" && (NEXT[nextKey] || canCancel) && (
            <Card className="flex flex-col gap-3">
              <h3 className="font-bold">تحديث الحالة</h3>
              {nextKey === "preparing_delivery" && (
                <Field label="طريقة التوصيل" id="dm">
                  <select id="dm" value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls + " max-w-xs"}>
                    {Object.entries(DELIVERY_METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
              )}
              {err && <ErrorBox>{err}</ErrorBox>}
              <div className="flex flex-wrap gap-2">
                {NEXT[nextKey]?.map((n) => (
                  <Button key={n.to} busy={busy === n.to} onClick={() => setStatus(n.to, n.to, n.to === "out_for_delivery" ? { p_delivery_method: method } : {})}>{n.label}</Button>
                ))}
                {canCancel && <Button variant="danger" onClick={() => setCancelOpen(!cancelOpen)}>إلغاء الطلب</Button>}
              </div>
              {cancelOpen && (
                <div className="flex flex-col gap-2 rounded-xl bg-danger-soft/50 p-3">
                  <input aria-label="سبب الإلغاء" value={reasonText} onChange={(e) => setReasonText(e.target.value)} className={inputCls} placeholder="سبب الإلغاء (يظهر للعميل)" />
                  <Button variant="danger" busy={busy === "cancel"} disabled={reasonText.trim().length < 3} onClick={() => setStatus("cancel", "cancelled", { p_note: reasonText.trim() })}>تأكيد الإلغاء</Button>
                </div>
              )}
            </Card>
          )}
          {o.status === "rejected" && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">تم الرفض: {o.rejection_reason}</p>}
          {o.status === "cancelled" && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">ملغي: {o.cancellation_reason}</p>}
        </div>

        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-1 text-sm">
            <h3 className="mb-1 font-bold">العميل</h3>
            <p>{o.customer_name}</p>
            <a href={`tel:${o.customer_phone}`} dir="ltr" className="text-right font-semibold text-brand">{o.customer_phone}</a>
            <p className="mt-1">{o.fulfillment === "delivery" ? "توصيل" : "استلام من الصيدلية"}</p>
            {o.delivery_address && <p className="text-muted">{o.delivery_address.area_name} – {addressText(o.delivery_address as never)}</p>}
            {o.delivery_method && <p className="text-muted">التوصيل: {DELIVERY_METHOD_LABEL[o.delivery_method]}</p>}
            {o.customer_note && <p className="mt-1 rounded-lg bg-ground p-2">ملاحظة العميل: {o.customer_note}</p>}
          </Card>
          <Card className="flex flex-col gap-2 text-sm">
            <h3 className="font-bold">الدفع: {PAYMENT_LABEL[o.payment_method]}</h3>
            <Badge className="self-start" tone={o.payment_status === "received" ? "ok" : o.payment_status === "customer_reported" ? "warn" : "neutral"}>{PAYMENT_STATUS_LABEL[o.payment_status]}</Badge>
            {o.payment_reference && <p>مرجع التحويل من العميل: <b>{o.payment_reference}</b></p>}
            {o.payment_method !== "cash" && o.payment_status === "customer_reported" && <p className="text-xs text-muted">راجع حسابك قبل التأكيد. المنصة لا تتحقق من التحويلات.</p>}
            {o.payment_status !== "received" && !["pending", "rejected", "cancelled"].includes(o.status) && (
              <Button variant="secondary" busy={busy === "paid"} onClick={async () => { setBusy("paid"); const { error } = await supabase().rpc("mark_payment_received", { p_order: o.id, p_received: true }); setBusy(null); if (error) setErr(errText(error)); else data.reload(); }}>تم استلام المبلغ</Button>
            )}
          </Card>
          <Card className="text-sm">
            <h3 className="mb-2 font-bold">سجل الطلب</h3>
            <ol className="flex flex-col gap-2 border-r-2 border-line pr-3">
              {hist.map((h, i) => (
                <li key={h.id}><p className="font-semibold">{i > 0 && hist[i - 1].to_status === h.to_status ? "تحديث" : STATUS_LABEL[h.to_status]}</p><p className="text-xs text-muted">{dateTime(h.created_at)} · {h.actor_role === "customer" ? "العميل" : h.actor_role === "admin" ? "الإدارة" : "الصيدلية"}{h.note && ` · ${h.note}`}</p></li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}

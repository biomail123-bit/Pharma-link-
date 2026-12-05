"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLoad, must } from "@/lib/data";
import { replaceCart } from "@/lib/cart";
import {
  ACTIVE_STATUSES, DELIVERY_METHOD_LABEL, PAYMENT_LABEL, PAYMENT_STATUS_LABEL, STATUS_LABEL, STATUS_TONE,
  dateTime, egp, errText, productLabel, timeAgo, type OrderStatus,
} from "@/lib/format";
import { addressText } from "@/components/address-form";
import { BackHeader, Badge, Button, Card, Empty, ErrorBox, Field, Loading, Stars, cx, inputCls } from "@/components/ui";
import { ReorderButton } from "@/components/reorder-button";
import { EnableNotices } from "@/components/live-notices";

type Order = {
  id: string; order_number: string; status: OrderStatus; fulfillment: "delivery" | "pickup"; pharmacy_id: string; customer_id: string;
  delivery_address: Record<string, string | null> | null; subtotal_estimated: number; subtotal_confirmed: number | null; delivery_fee: number;
  total_estimated: number; total_confirmed: number | null; delivery_method: string | null; delivery_eta_min: number | null; customer_note: string | null;
  pharmacy_note: string | null; rejection_reason: string | null; cancellation_reason: string | null; cancelled_by: string | null; created_at: string;
  payment_method: string; payment_status: string; payment_reference: string | null;
  pharmacies: { name_ar: string; address_line: string; phone: string } | null;
};
type Item = { id: string; product_id: string; product_snapshot: Record<string, string | number | null>; quantity: number; unit_price_estimated: number; unit_price_confirmed: number | null; is_available_confirmed: boolean | null };
type Hist = { id: number; to_status: OrderStatus; actor_role: string; note: string | null; created_at: string };
type Alt = { pharmacy_id: string; pharmacy_name: string; rating_avg: number; items_total: number; items_available: number; items_count: number; last_updated_at: string; pickup_enabled: boolean; delivery_enabled: boolean };

const STEPS: Record<"delivery" | "pickup", OrderStatus[]> = {
  delivery: ["pending", "accepted", "preparing", "out_for_delivery", "delivered"],
  pickup: ["pending", "accepted", "preparing", "ready_for_pickup", "delivered"],
};
const STEP_EMOJI: Record<string, string> = { pending: "📝", accepted: "✅", preparing: "💊", out_for_delivery: "🛵", ready_for_pickup: "🏪", delivered: "🎉" };
const STEP_LABEL: Record<string, string> = { pending: "اتبعت", accepted: "اتقبل", preparing: "بيتجهز", out_for_delivery: "في الطريق", ready_for_pickup: "جاهز", delivered: "اتسلم" };
const clock = (s: string) => new Intl.DateTimeFormat("ar-EG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" }).format(new Date(s));
const CANCEL_REASONS = ["لم أعد بحاجة للطلب", "وجدت سعرًا أفضل", "التأخير في الرد", "طلبت بالخطأ", "سبب آخر"];

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState(CANCEL_REASONS[0]);
  const [reasonText, setReasonText] = useState("");
  const [payRef, setPayRef] = useState("");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [complaint, setComplaint] = useState<{ open: boolean; subject: string; body: string; sent: boolean }>({ open: false, subject: "", body: "", sent: false });

  const data = useLoad(async () => {
    const sb = supabase();
    const [o, it, h, rv] = await Promise.all([
      sb.from("orders").select("*, pharmacies(name_ar, address_line, phone)").eq("id", id).maybeSingle(),
      sb.from("order_items").select("id, product_id, product_snapshot, quantity, unit_price_estimated, unit_price_confirmed, is_available_confirmed").eq("order_id", id),
      sb.from("order_status_history").select("id, to_status, actor_role, note, created_at").eq("order_id", id).order("created_at"),
      sb.from("order_reviews").select("rating, comment").eq("order_id", id).maybeSingle(),
    ]);
    return { order: must(o) as unknown as Order | null, items: must(it) as Item[], hist: must(h) as Hist[], review: must(rv) as { rating: number; comment: string | null } | null };
  }, [id]);
  const o = data.data?.order;

  // live updates while the order is open
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(`order-${id}`).on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` }, () => data.reload()).subscribe();
    // fallback for dropped mobile connections: refresh every 20 s while the tab is visible
    const t = setInterval(() => { if (document.visibilityState === "visible") data.reload(); }, 20000);
    return () => { sb.removeChannel(ch); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const payInfo = useLoad(async () => {
    if (!o || o.payment_method === "cash" || ["pending", "rejected", "cancelled"].includes(o.status)) return null;
    return must(await supabase().rpc("get_order_payment_info", { p_order: o.id })) as { instapay_address: string | null; wallet_number: string | null; pharmacy_phone: string } | null;
  }, [o?.id, o?.status, o?.payment_method]);
  const alts = useLoad(async () => {
    if (!o || o.status !== "rejected") return [] as Alt[];
    return must(await supabase().rpc("get_order_alternatives", { p_order: o.id })) as Alt[];
  }, [o?.id, o?.status]);

  const act = async (key: string, fn: () => PromiseLike<{ error: unknown }>) => {
    setBusy(key); setErr(null);
    const { error } = await fn();
    setBusy(null);
    if (error) { setErr(errText(error)); return false; }
    data.reload();
    return true;
  };

  const orderFrom = async (a: Alt) => {
    setBusy("alt-" + a.pharmacy_id);
    const items = data.data!.items;
    const { data: live, error } = await supabase().rpc("get_pharmacy_offers", { p_pharmacy: a.pharmacy_id, p_products: items.map((i) => i.product_id) });
    setBusy(null);
    if (error) return setErr(errText(error));
    const map = new Map((live as { product_id: string; price: number; is_available: boolean }[]).map((r) => [r.product_id, r]));
    const avail = items.filter((i) => map.get(i.product_id)?.is_available);
    if (!avail.length) return setErr("المنتجات لم تعد متوفرة في هذه الصيدلية");
    replaceCart({
      pharmacyId: a.pharmacy_id, pharmacyName: a.pharmacy_name, replacesOrderId: o!.id,
      items: avail.map((i) => ({ productId: i.product_id, name: String(i.product_snapshot.name_ar), detail: productLabel(i.product_snapshot as never), price: Number(map.get(i.product_id)!.price), qty: i.quantity, regulatoryClass: String(i.product_snapshot.regulatory_class ?? "") })),
    });
    router.push("/cart");
  };

  if (data.loading && !data.data) return <><BackHeader title="الطلب" href="/orders" /><Loading /></>;
  if (data.error) return <><BackHeader title="الطلب" href="/orders" /><div className="p-4"><ErrorBox onRetry={data.reload}>{data.error}</ErrorBox></div></>;
  if (!o) return <><BackHeader title="الطلب" href="/orders" /><div className="p-4"><Empty title="الطلب غير موجود" body={!user ? "سجّل الدخول لعرض طلباتك." : undefined} /></div></>;

  const { items, hist, review } = data.data!;
  const steps = STEPS[o.fulfillment];
  const curIdx = steps.indexOf(o.status);
  const confirmed = !["pending", "rejected"].includes(o.status) && items.some((i) => i.is_available_confirmed !== null);
  const isActive = ACTIVE_STATUSES.includes(o.status);
  const canCancel = o.status === "pending" || o.status === "accepted";

  return (
    <main>
      <BackHeader title={`طلب ${o.order_number}`} href="/orders" />
      <div className="flex flex-col gap-4 p-4">
        <Card className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold">{o.pharmacies?.name_ar}</p>
            <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
          </div>
          <p className="text-xs text-muted">{o.fulfillment === "delivery" ? "توصيل" : "استلام من الصيدلية"} · {dateTime(o.created_at)}</p>
          {o.status === "pending" && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">في انتظار تأكيد الصيدلية للتوفر والسعر. ستصلك إشعار فور الرد.</p>}
          {(isActive || o.status === "delivered") && (
            <ol className="mt-2 flex items-start" aria-label="مراحل الطلب">
              {steps.map((s, i) => {
                const done = i <= curIdx;
                const at = [...hist].reverse().find((h) => h.to_status === s)?.created_at;
                return (
                  <li key={s} className="relative flex flex-1 flex-col items-center gap-1 text-center" aria-current={i === curIdx ? "step" : undefined}>
                    {i > 0 && <span aria-hidden className={cx("absolute left-1/2 top-5 h-1 w-full -translate-y-1/2 rounded-full", done ? "bg-brand" : "bg-line")} />}
                    <span className={cx("relative z-10 grid h-10 w-10 place-items-center rounded-full text-xl transition", done ? "bg-brand-soft shadow-[0_4px_12px_rgb(11_107_92/0.25)]" : "bg-[#f1f4f3] opacity-50 grayscale", i === curIdx && isActive && "ring-2 ring-brand animate-pulse")}>
                      <span aria-hidden>{STEP_EMOJI[s]}</span>
                    </span>
                    <span className={cx("text-[11px] leading-tight", i === curIdx ? "font-bold text-brand" : done ? "text-ink" : "text-muted")}>{STEP_LABEL[s]}</span>
                    {done && at && <span className="num text-[10px] text-muted">{clock(at)}</span>}
                  </li>
                );
              })}
            </ol>
          )}
          {isActive && o.fulfillment === "delivery" && o.delivery_eta_min && o.status !== "pending" && (
            <p className="flex items-center gap-2 rounded-xl bg-brand-soft p-3 text-sm text-brand"><span aria-hidden>⏱️</span> وقت التوصيل المتوقع حوالي {o.delivery_eta_min} دقيقة من القبول</p>
          )}
          {isActive && <p className="text-xs text-muted">الصفحة دي بتتحدث لوحدها، وهيوصلك إشعار مع كل خطوة.</p>}
          {isActive && <EnableNotices />}
          {o.status === "rejected" && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">رفضت الصيدلية الطلب: {o.rejection_reason}</p>}
          {o.status === "cancelled" && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">تم الإلغاء{o.cancelled_by === "customer" ? " بواسطتك" : o.cancelled_by === "pharmacy" ? " بواسطة الصيدلية" : ""}: {o.cancellation_reason}</p>}
          {o.pharmacy_note && <p className="text-sm">ملاحظة الصيدلية: {o.pharmacy_note}</p>}
          {o.status === "out_for_delivery" && o.delivery_method && <p className="text-sm">التوصيل عن طريق: {DELIVERY_METHOD_LABEL[o.delivery_method]}</p>}
          {o.status === "ready_for_pickup" && <p className="text-sm">طلبك جاهز. العنوان: {o.pharmacies?.address_line}</p>}
          {!["pending", "rejected", "cancelled"].includes(o.status) && o.pharmacies?.phone && (
            <a href={`tel:${o.pharmacies.phone}`} className="text-sm font-semibold text-brand">اتصل بالصيدلية: <span dir="ltr">{o.pharmacies.phone}</span></a>
          )}
        </Card>

        {o.status === "rejected" && (
          <section className="flex flex-col gap-2">
            <h2 className="font-bold">صيدليات بديلة عندها نفس المنتجات</h2>
            <p className="text-xs text-muted">لن يتم تحويل طلبك تلقائيًا. اختر صيدلية لتجهيز سلة جديدة وراجعها قبل الإرسال.</p>
            {alts.loading && <Loading />}
            {alts.data?.length === 0 && <Empty title="لا توجد بدائل حاليًا" body="جرّب البحث عن كل منتج على حدة." />}
            {alts.data?.map((a) => (
              <Card key={a.pharmacy_id} className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{a.pharmacy_name}</p>
                  <p className="text-xs text-muted">متوفر {a.items_available} من {a.items_count} · {egp(a.items_total)} · تحديث {timeAgo(a.last_updated_at)}</p>
                </div>
                <Button variant="secondary" busy={busy === "alt-" + a.pharmacy_id} onClick={() => orderFrom(a)} className="py-2 text-sm">اطلب من هنا</Button>
              </Card>
            ))}
          </section>
        )}

        <Card className="flex flex-col gap-2 text-sm">
          <h2 className="font-bold">المنتجات</h2>
          {items.map((i) => {
            const s = i.product_snapshot;
            const price = i.unit_price_confirmed ?? i.unit_price_estimated;
            return (
              <div key={i.id} className={cx("flex justify-between gap-2", i.is_available_confirmed === false && "opacity-60")}>
                <div className="min-w-0">
                  <p className="truncate">{i.quantity} × {String(s.name_ar)}</p>
                  <p className="text-xs text-muted">{productLabel(s as never)}</p>
                  {i.is_available_confirmed === false && <Badge tone="danger">غير متوفر – لن يُحسب</Badge>}
                  {i.unit_price_confirmed != null && Number(i.unit_price_confirmed) !== Number(i.unit_price_estimated) && (
                    <p className="text-xs text-warn">السعر تغير من {egp(i.unit_price_estimated)} إلى {egp(i.unit_price_confirmed)}</p>
                  )}
                </div>
                <span className="num">{i.is_available_confirmed === false ? "—" : egp(price * i.quantity)}</span>
              </div>
            );
          })}
          <hr className="border-line" />
          <div className="flex justify-between"><span>قيمة المنتجات</span><span className="num">{egp(o.subtotal_confirmed ?? o.subtotal_estimated)}</span></div>
          {o.fulfillment === "delivery" && <div className="flex justify-between"><span>التوصيل</span><span className="num">{Number(o.delivery_fee) ? egp(o.delivery_fee) : "مجاني"}</span></div>}
          <div className="flex justify-between text-base font-bold"><span>{confirmed ? "الإجمالي النهائي" : "الإجمالي التقديري"}</span><span className="num">{egp(o.total_confirmed ?? o.total_estimated)}</span></div>
          {o.delivery_address && <p className="text-xs text-muted">العنوان: {o.delivery_address.area_name} – {addressText(o.delivery_address as never)}</p>}
        </Card>

        <Card className="flex flex-col gap-2 text-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">الدفع: {PAYMENT_LABEL[o.payment_method]}</h2>
            <Badge tone={o.payment_status === "received" ? "ok" : o.payment_status === "customer_reported" ? "info" : "neutral"}>{PAYMENT_STATUS_LABEL[o.payment_status]}</Badge>
          </div>
          {o.payment_method === "cash" && <p className="text-muted">ادفع المبلغ النهائي عند {o.fulfillment === "delivery" ? "استلام الطلب من المندوب" : "الاستلام من الصيدلية"}.</p>}
          {o.payment_method !== "cash" && o.status === "pending" && <p className="text-muted">بيانات التحويل ستظهر بعد قبول الصيدلية وتأكيد المبلغ النهائي.</p>}
          {payInfo.data && (
            <div className="rounded-xl bg-brand-soft p-3">
              <p>حوّل <b className="num">{egp(o.total_confirmed ?? o.total_estimated)}</b> إلى:</p>
              <p dir="ltr" className="text-left text-base font-bold">{payInfo.data.instapay_address ?? payInfo.data.wallet_number ?? "تواصل مع الصيدلية"}</p>
            </div>
          )}
          {payInfo.data && o.payment_status === "unpaid" && isActive && (
            <form onSubmit={(e) => { e.preventDefault(); act("pay", () => supabase().rpc("report_payment", { p_order: o.id, p_reference: payRef.trim() || null })); }} className="flex flex-col gap-2">
              <Field label="رقم العملية أو آخر 4 أرقام من حسابك (اختياري)" id="ref"><input id="ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} maxLength={60} className={inputCls} /></Field>
              <Button variant="secondary" busy={busy === "pay"}>حوّلت المبلغ</Button>
            </form>
          )}
          {o.payment_status === "customer_reported" && <p className="text-muted">أبلغت الصيدلية بالتحويل{o.payment_reference && ` (مرجع: ${o.payment_reference})`}. ستؤكد الصيدلية الاستلام.</p>}
        </Card>

        {err && <ErrorBox>{err}</ErrorBox>}

        {canCancel && !cancelOpen && <Button variant="danger" onClick={() => setCancelOpen(true)}>إلغاء الطلب</Button>}
        {canCancel && cancelOpen && (
          <Card className="flex flex-col gap-2">
            <h2 className="font-bold">سبب الإلغاء</h2>
            <select aria-label="سبب الإلغاء" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls}>
              {CANCEL_REASONS.map((r) => <option key={r}>{r}</option>)}
            </select>
            {reason === "سبب آخر" && <input aria-label="اكتب السبب" value={reasonText} onChange={(e) => setReasonText(e.target.value)} className={inputCls} placeholder="اكتب السبب" />}
            <div className="flex gap-2">
              <Button variant="danger" block busy={busy === "cancel"} onClick={async () => { const ok = await act("cancel", () => supabase().rpc("set_order_status", { p_order: o.id, p_status: "cancelled", p_note: reason === "سبب آخر" ? reasonText.trim() || reason : reason })); if (ok) setCancelOpen(false); }}>تأكيد الإلغاء</Button>
              <Button variant="secondary" block onClick={() => setCancelOpen(false)}>رجوع</Button>
            </div>
          </Card>
        )}

        {o.status === "delivered" && (
          <Card className="flex flex-col gap-2">
            <h2 className="font-bold">تقييم الصيدلية</h2>
            {review ? (
              <p className="flex items-center gap-2 text-sm"><Stars value={review.rating} size={18} /> {review.comment}</p>
            ) : (
              <>
                <div className="flex gap-1" role="radiogroup" aria-label="التقييم">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} role="radio" aria-checked={rating === n} aria-label={`${n} نجوم`} onClick={() => setRating(n)} className={cx("text-3xl", n <= rating ? "text-[#e6a700]" : "text-line")}>★</button>
                  ))}
                </div>
                <textarea aria-label="تعليق" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={2} placeholder="تعليق (اختياري)" className={inputCls} />
                <Button disabled={!rating} busy={busy === "review"} onClick={() => act("review", () => supabase().rpc("submit_review", { p_order: o.id, p_rating: rating, p_comment: comment.trim() || null }))}>إرسال التقييم</Button>
              </>
            )}
          </Card>
        )}

        {!isActive && (
          complaint.sent ? <p className="text-center text-sm text-ok">تم إرسال الشكوى، سيتواصل معك فريق الدعم.</p> :
          complaint.open ? (
            <Card className="flex flex-col gap-2">
              <h2 className="font-bold">شكوى بخصوص الطلب</h2>
              <input aria-label="الموضوع" placeholder="الموضوع" value={complaint.subject} onChange={(e) => setComplaint({ ...complaint, subject: e.target.value })} maxLength={120} className={inputCls} />
              <textarea aria-label="التفاصيل" placeholder="اكتب التفاصيل" value={complaint.body} onChange={(e) => setComplaint({ ...complaint, body: e.target.value })} maxLength={2000} rows={4} className={inputCls} />
              <Button busy={busy === "complaint"} disabled={complaint.subject.trim().length < 3 || complaint.body.trim().length < 10} onClick={async () => {
                const ok = await act("complaint", () => supabase().from("complaints").insert({ customer_id: user!.id, order_id: o.id, pharmacy_id: o.pharmacy_id, subject: complaint.subject.trim(), body: complaint.body.trim() }));
                if (ok) setComplaint({ ...complaint, open: false, sent: true });
              }}>إرسال الشكوى</Button>
            </Card>
          ) : <button onClick={() => setComplaint({ ...complaint, open: true })} className="text-sm text-muted underline">عندك مشكلة في الطلب؟ قدّم شكوى</button>
        )}

        <Card className="text-sm">
          <h2 className="mb-2 font-bold">سجل الطلب</h2>
          <ol className="flex flex-col gap-2 border-r-2 border-line pr-3">
            {hist.map((h, i) => (
              <li key={h.id}>
                <p className="font-semibold">{i > 0 && hist[i - 1].to_status === h.to_status ? "تحديث" : STATUS_LABEL[h.to_status]}</p>
                <p className="text-xs text-muted">{dateTime(h.created_at)}{h.note && ` · ${h.note}`}</p>
              </li>
            ))}
          </ol>
        </Card>
        <Link href="/orders" className="text-center text-sm text-brand">كل طلباتي</Link>
        {["delivered", "cancelled"].includes(o.status) && <ReorderButton orderId={o.id} />}
      </div>
    </main>
  );
}

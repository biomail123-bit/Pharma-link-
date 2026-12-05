"use client";
import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { cairoDate } from "@/lib/dates";
import { STATUS_LABEL, STATUS_TONE, dateOnly, egp, timeAgo, type OrderStatus } from "@/lib/format";
import { expiresSoon, expiryLabel, isLow } from "@/lib/stock-alerts";
import { Badge, Card, ErrorBox, Loading, cx } from "@/components/ui";

const SUB_LABEL: Record<string, string> = { trial: "تجربة مجانية", active: "مدفوع", past_due: "متأخر السداد", cancelled: "ملغي", expired: "منتهي" };
type Day = { day: string; orders: number; revenue: number };
type Ord = { id: string; order_number: string; status: OrderStatus; fulfillment: string; customer_name: string; total_estimated: number; total_confirmed: number | null; created_at: string };
type Inv = { id: string; quantity: number | null; low_stock_at: number | null; expiry_date: string | null; is_available: boolean; products: { name_ar: string; strength: string | null } | null };

export default function PharmacyHome() {
  const { ph } = usePharmacy();
  const today = cairoDate();
  const rep = useLoad(async () => must(await supabase().rpc("pharmacy_report", { p_pharmacy: ph.id, p_from: today, p_to: today })) as Record<string, number>, [ph.id, today]);
  const sales = useLoad(async () => must(await supabase().rpc("pharmacy_daily_sales", { p_pharmacy: ph.id, p_days: 14 })) as Day[], [ph.id, today]);
  const latest = useLoad(async () => must(await supabase().from("orders").select("id, order_number, status, fulfillment, customer_name, total_estimated, total_confirmed, created_at").eq("pharmacy_id", ph.id).order("created_at", { ascending: false }).limit(8)) as Ord[], [ph.id]);
  const inv = useLoad(async () => must(await supabase().from("pharmacy_inventory").select("id, quantity, low_stock_at, expiry_date, is_available, products(name_ar, strength)").eq("pharmacy_id", ph.id).limit(3000)) as unknown as Inv[], [ph.id]);
  const sub = useLoad(async () => must(await supabase().from("pharmacy_subscriptions").select("status, price_monthly, current_period_end, trial_ends_at, subscription_plans(name_ar)").eq("pharmacy_id", ph.id).order("created_at", { ascending: false }).limit(1).maybeSingle()) as unknown as { status: string; price_monthly: number; current_period_end: string; trial_ends_at: string | null; subscription_plans: { name_ar: string } | null } | null, [ph.id]);

  const r = rep.data;
  const low = (inv.data ?? []).filter((i) => isLow(i)).sort((a, b) => (a.quantity ?? 0) - (b.quantity ?? 0));
  const exp = (inv.data ?? []).filter((i) => expiresSoon(i)).sort((a, b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? ""));
  const nowLabel = new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Cairo" }).format(new Date());

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-[28px] bg-[linear-gradient(135deg,#0b3f36,#0e5a4b)] p-5 text-white shadow-[0_12px_30px_rgb(7_45_38/0.35)]">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-sm text-white/70">{nowLabel}</p>
            <h1 className="text-xl font-bold">أهلًا، {ph.name_ar} 👋</h1>
          </div>
          <Link href="/pharmacy/orders" className="rounded-full bg-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/25">كل الطلبات ‹</Link>
        </div>
        {rep.error && <ErrorBox onRetry={rep.reload}>{rep.error}</ErrorBox>}
        {!r ? <Loading /> : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <BigCard emoji="💰" label="مبيعات اليوم" value={egp(r.revenue_confirmed)} sub="من الطلبات المسلّمة" />
            <BigCard emoji="🔔" label="طلبات جديدة" value={r.pending} sub="مستنية ردّك" hot={r.pending > 0} />
            <BigCard emoji="💊" label="قيد التنفيذ" value={r.in_progress} sub="بتتجهز أو في الطريق" />
            <BigCard emoji="✅" label="اتسلّمت النهارده" value={r.completed} sub={r.avg_response_min != null ? `متوسط الرد ${r.avg_response_min} دقيقة` : "متوسط الرد —"} />
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-[24px] bg-[#0b3f36] p-5 text-white lg:col-span-2" aria-labelledby="sales-h">
          <SalesChart days={sales.data} error={sales.error} />
        </section>
        <Card className="flex flex-col gap-3">
          <h2 className="font-bold">تنبيهات المخزون</h2>
          {inv.loading && !inv.data && <Loading />}
          {inv.data && low.length === 0 && exp.length === 0 && <p className="text-sm text-ok">✅ مفيش نواقص ولا صلاحية قريبة.</p>}
          {low.length > 0 && (
            <div className="rounded-2xl bg-warn-soft p-3 text-sm">
              <p className="mb-1 font-bold text-warn">📉 {low.length} صنف قرّب يخلص</p>
              <ul className="flex flex-col gap-0.5">{low.slice(0, 4).map((i) => <li key={i.id} className="flex justify-between gap-2"><span className="truncate">{i.products?.name_ar}</span><span className="num shrink-0 font-semibold">{i.quantity} قطعة</span></li>)}</ul>
            </div>
          )}
          {exp.length > 0 && (
            <div className="rounded-2xl bg-danger-soft p-3 text-sm">
              <p className="mb-1 font-bold text-danger">⏰ {exp.length} صنف صلاحيته قريبة</p>
              <ul className="flex flex-col gap-0.5">{exp.slice(0, 4).map((i) => <li key={i.id} className="flex justify-between gap-2"><span className="truncate">{i.products?.name_ar}</span><span className="shrink-0 font-semibold">{expiryLabel(i.expiry_date)?.text}</span></li>)}</ul>
            </div>
          )}
          {r && r.inventory_stale > 0 && <p className="rounded-2xl bg-[#eef1f0] p-3 text-sm">🕒 {r.inventory_stale} صنف ما اتحدّثش من أسبوع. العملاء بيشوفوا تاريخ آخر تحديث.</p>}
          <Link href="/pharmacy/inventory" className="text-sm font-semibold text-brand">افتح المخزون ‹</Link>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">آخر الطلبات</h2>
            <Link href="/pharmacy/orders" className="text-sm text-brand">كل الطلبات</Link>
          </div>
          {latest.loading && !latest.data && <Loading />}
          {latest.data?.length === 0 && <p className="text-sm text-muted">لسه مفيش طلبات.</p>}
          {!!latest.data?.length && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-line text-xs text-muted">
                    {["رقم الطلب", "العميل", "النوع", "الإجمالي", "الحالة", "من"].map((h) => <th key={h} className="px-2 py-2 text-right font-medium">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {latest.data.map((o) => (
                    <tr key={o.id} className="border-b border-line/60 last:border-0 hover:bg-[#f3f8f6]">
                      <td className="px-2 py-2.5"><Link href={`/pharmacy/orders/${o.id}`} className="num font-semibold text-brand">{o.order_number}</Link></td>
                      <td className="px-2 py-2.5">{o.customer_name}</td>
                      <td className="px-2 py-2.5">{o.fulfillment === "delivery" ? "🛵 توصيل" : "🏪 استلام"}</td>
                      <td className="num px-2 py-2.5 font-semibold">{egp(o.total_confirmed ?? o.total_estimated)}</td>
                      <td className="px-2 py-2.5"><Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge></td>
                      <td className="px-2 py-2.5 text-xs text-muted">{timeAgo(o.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card className="flex flex-col gap-1 text-sm">
          <h2 className="font-bold">الاشتراك</h2>
          {sub.data ? (
            <>
              <p>{sub.data.subscription_plans?.name_ar} · {egp(sub.data.price_monthly)} / شهر</p>
              <p><Badge tone={sub.data.status === "past_due" ? "danger" : sub.data.status === "trial" ? "info" : "ok"}>{SUB_LABEL[sub.data.status] ?? sub.data.status}</Badge></p>
              <p className="text-muted">ينتهي في {dateOnly(sub.data.current_period_end)}</p>
            </>
          ) : <p className="text-muted">يبدأ الاشتراك التجريبي عند تفعيل الصيدلية.</p>}
        </Card>
      </div>
    </div>
  );
}

function BigCard({ emoji, label, value, sub, hot }: { emoji: string; label: string; value: React.ReactNode; sub: string; hot?: boolean }) {
  return (
    <div className={cx("flex flex-col gap-1 rounded-2xl p-4 backdrop-blur", hot ? "bg-[#f5b942] text-[#3a2600]" : "bg-white/10")}>
      <p className="flex items-center gap-2 text-sm opacity-85"><span aria-hidden className="text-xl">{emoji}</span>{label}</p>
      <p className="num text-3xl font-bold leading-tight">{value}</p>
      <p className="text-xs opacity-75">{sub}</p>
    </div>
  );
}

const BAR = "#5fd3b5";
function SalesChart({ days, error }: { days: Day[] | null; error: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!days) return <Loading />;
  const total = days.reduce((s, d) => s + Number(d.revenue), 0);
  const orders = days.reduce((s, d) => s + d.orders, 0);
  const max = Math.max(...days.map((d) => Number(d.revenue)), 1);
  const peak = days.findIndex((d) => Number(d.revenue) === max && max > 1);
  const H = 160;
  const fmtDay = (s: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ar-EG", { ...opts, timeZone: "UTC" }).format(new Date(s + "T00:00:00Z"));
  const h = hover != null ? days[hover] : null;
  return (
    <>
      <div className="mb-10 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="sales-h" className="font-bold">المبيعات آخر 14 يوم</h2>
          <p className="text-xs text-white/65">الطلبات المسلّمة بالجنيه المصري</p>
        </div>
        <div className="text-left">
          <p className="num text-2xl font-bold">{egp(total)}</p>
          <p className="text-xs text-white/65">{orders} طلب</p>
        </div>
      </div>
      <div className="relative" onMouseLeave={() => setHover(null)}>
        {h && (
          <div role="status" className="pointer-events-none absolute -top-10 left-1/2 z-10 -translate-x-1/2 rounded-xl bg-white px-3 py-1.5 text-xs text-ink shadow-lg">
            <b>{fmtDay(h.day, { weekday: "long", day: "numeric", month: "long" })}</b> · <span className="num">{egp(h.revenue)}</span> · {h.orders} طلب
          </div>
        )}
        <div className="relative flex items-end gap-[2px] border-b border-white/25" style={{ height: H }} dir="ltr">
          {[0.5, 1].map((g) => <div key={g} aria-hidden className="absolute inset-x-0 border-t border-dashed border-white/10" style={{ bottom: g * (H - 20) }} />)}
          {days.map((d, i) => {
            const v = Number(d.revenue);
            const bh = v > 0 ? Math.max(4, (v / max) * (H - 20)) : 0;
            return (
              <button key={d.day} type="button" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => setHover(i)}
                aria-label={`${fmtDay(d.day, { day: "numeric", month: "long" })}: ${egp(v)}، ${d.orders} طلب`}
                className="relative flex h-full flex-1 items-end justify-center outline-none focus-visible:bg-white/10">
                {i === peak && <span className="num absolute text-[10px] font-semibold text-white/85" style={{ bottom: bh + 4 }}>{Math.round(v)}</span>}
                <span className="block w-full max-w-7 rounded-t-[4px] transition-opacity" style={{ height: bh, background: BAR, opacity: hover == null || hover === i ? 1 : 0.55 }} />
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 flex gap-[2px] text-[10px] text-white/60" dir="ltr">
          {days.map((d, i) => <span key={d.day} className="flex-1 text-center">{i % 2 === (days.length - 1) % 2 ? fmtDay(d.day, { day: "numeric" }) : ""}</span>)}
        </div>
      </div>
      <table className="sr-only">
        <caption>المبيعات اليومية</caption>
        <thead><tr><th>اليوم</th><th>المبيعات</th><th>الطلبات</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.day}><td>{d.day}</td><td>{egp(d.revenue)}</td><td>{d.orders}</td></tr>)}</tbody>
      </table>
    </>
  );
}

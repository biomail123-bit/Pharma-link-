"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { cairoDate, daysAgo } from "@/lib/dates";
import { STATUS_LABEL, dateTime, egp, type OrderStatus } from "@/lib/format";
import { Kpi, PageHead, Table } from "@/components/staff-shell";
import { Button, Card, ErrorBox, Loading, Stars, inputCls } from "@/components/ui";
import { downloadCsv } from "@/lib/csv";

type Rep = {
  total: number; pending: number; in_progress: number; completed: number; rejected: number; cancelled: number; pickup: number; delivery: number;
  revenue_confirmed: number; avg_response_min: number | null; inventory_updates: number; inventory_total: number; inventory_stale: number;
  rating_avg: number; rating_count: number; top_products: { name: string; strength: string | null; qty: number; orders: number }[];
  recent_reviews: { rating: number; comment: string | null; created_at: string }[]; monthly: { month: string; orders: number; completed: number }[];
};

export default function Reports() {
  const { ph } = usePharmacy();
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(cairoDate());
  const rep = useLoad(async () => must(await supabase().rpc("pharmacy_report", { p_pharmacy: ph.id, p_from: from, p_to: to })) as Rep, [ph.id, from, to]);
  const r = rep.data;
  const max = Math.max(1, ...(r?.monthly ?? []).map((m) => m.orders));
  const exportOrders = async () => {
    const { data } = await supabase().from("orders").select("order_number, created_at, status, fulfillment, customer_name, total_estimated, total_confirmed, payment_method, payment_status").eq("pharmacy_id", ph.id).gte("created_at", `${from}T00:00:00+02:00`).lte("created_at", `${to}T23:59:59+02:00`).order("created_at");
    downloadCsv(`orders-${from}-${to}.csv`, [["رقم الطلب", "التاريخ", "الحالة", "النوع", "العميل", "الإجمالي التقديري", "الإجمالي النهائي", "الدفع", "حالة الدفع"], ...(data ?? []).map((o) => [o.order_number, dateTime(o.created_at), STATUS_LABEL[o.status as OrderStatus], o.fulfillment === "delivery" ? "توصيل" : "استلام", o.customer_name, o.total_estimated, o.total_confirmed, o.payment_method, o.payment_status])]);
  };

  return (
    <>
      <PageHead title="التقارير" action={
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="من" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls + " w-auto py-2"} />
          <input aria-label="إلى" type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls + " w-auto py-2"} />
          <Button variant="secondary" className="py-2" onClick={exportOrders}>تصدير الطلبات CSV</Button>
        </div>
      } />
      {rep.error && <ErrorBox onRetry={rep.reload}>{rep.error}</ErrorBox>}
      {!r ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="إجمالي الطلبات" value={r.total} sub={`${r.delivery} توصيل · ${r.pickup} استلام`} />
            <Kpi label="تم التسليم" value={r.completed} tone="ok" sub={r.total ? `نسبة إتمام ${Math.round((r.completed / r.total) * 100)}%` : undefined} />
            <Kpi label="مرفوض / ملغي" value={`${r.rejected} / ${r.cancelled}`} tone={r.rejected + r.cancelled ? "danger" : undefined} />
            <Kpi label="المبيعات المؤكدة" value={egp(r.revenue_confirmed)} />
            <Kpi label="متوسط وقت الرد" value={r.avg_response_min != null ? `${r.avg_response_min} دقيقة` : "—"} />
            <Kpi label="تحديثات المخزون" value={r.inventory_updates} sub={`${r.inventory_total} منتج · ${r.inventory_stale} قديم`} tone={r.inventory_stale ? "warn" : undefined} />
            <Kpi label="التقييم" value={r.rating_count ? Number(r.rating_avg).toFixed(1) : "—"} sub={`${r.rating_count} تقييم`} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <h3 className="mb-3 font-bold">الطلبات شهريًا (آخر 12 شهر)</h3>
              {r.monthly.length === 0 ? <p className="text-sm text-muted">لا توجد بيانات بعد.</p> : (
                <div className="flex h-40 items-end gap-2">
                  {r.monthly.map((m) => (
                    <div key={m.month} className="flex flex-1 flex-col items-center gap-1" title={`${m.orders} طلب · ${m.completed} مكتمل`}>
                      <span className="num text-[11px]">{m.orders}</span>
                      <div className="w-full rounded-t bg-brand" style={{ height: `${(m.orders / max) * 100}%`, minHeight: 4 }} />
                      <span className="text-[10px] text-muted">{m.month.slice(5)}/{m.month.slice(2, 4)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <h3 className="mb-2 font-bold">آخر التقييمات</h3>
              {r.recent_reviews.length === 0 && <p className="text-sm text-muted">لا توجد تقييمات بعد.</p>}
              <ul className="flex flex-col gap-2 text-sm">
                {r.recent_reviews.map((v, i) => <li key={i} className="flex items-center gap-2"><Stars value={v.rating} /> <span>{v.comment ?? ""}</span></li>)}
              </ul>
            </Card>
          </div>
          <h3 className="font-bold">الأكثر طلبًا</h3>
          {r.top_products.length === 0 ? <p className="text-sm text-muted">لا توجد طلبات في هذه الفترة.</p> : (
            <Table head={["المنتج", "الكمية", "عدد الطلبات"]} minWidth={480}>
              {r.top_products.map((t, i) => <tr key={i}><td>{t.name} {t.strength && <span className="text-xs text-muted">{t.strength}</span>}</td><td className="num">{t.qty}</td><td className="num">{t.orders}</td></tr>)}
            </Table>
          )}
        </>
      )}
    </>
  );
}

"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { cairoDate, daysAgo } from "@/lib/dates";
import { egp } from "@/lib/format";
import { Kpi, PageHead, Table } from "@/components/staff-shell";
import { ErrorBox, Loading, inputCls } from "@/components/ui";
import { downloadCsv } from "@/lib/csv";

type A = {
  completion: { total: number; delivered: number; rejected: number; cancelled: number; avg_response_min: number | null };
  top_products: { name: string; strength: string | null; qty: number; orders: number }[];
  orders_by_area: { area: string; orders: number }[];
  customer_activity: { new_customers: number; active_customers: number; repeat_customers: number };
  subscription_revenue: { paid: number; pending: number; by_plan: { plan: string; pharmacies: number; mrr: number }[] };
  inventory_reliability: { name: string; updates: number; reliability: number | null; lines_checked: number }[];
  most_active_pharmacies: { name: string; orders: number; completed: number; completion_rate: number | null; avg_response_min: number | null }[];
};

export default function Analytics() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(cairoDate());
  const a = useLoad(async () => must(await supabase().rpc("admin_analytics", { p_from: from, p_to: to })) as A, [from, to]);
  const x = a.data;
  return (
    <>
      <PageHead title="التحليلات" action={<div className="flex gap-2"><input aria-label="من" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls + " w-auto py-2"} /><input aria-label="إلى" type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls + " w-auto py-2"} /></div>} />
      {a.error && <ErrorBox onRetry={a.reload}>{a.error}</ErrorBox>}
      {!x ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
            <Kpi label="الطلبات" value={x.completion.total} />
            <Kpi label="نسبة الإتمام" value={x.completion.total ? `${Math.round((x.completion.delivered / x.completion.total) * 100)}%` : "—"} tone="ok" />
            <Kpi label="مرفوض / ملغي" value={`${x.completion.rejected} / ${x.completion.cancelled}`} />
            <Kpi label="متوسط وقت الرد" value={x.completion.avg_response_min != null ? `${x.completion.avg_response_min} د` : "—"} />
            <Kpi label="عملاء جدد / نشطون" value={`${x.customer_activity.new_customers} / ${x.customer_activity.active_customers}`} sub={`${x.customer_activity.repeat_customers} عميل متكرر`} />
            <Kpi label="تحصيل الاشتراكات" value={egp(x.subscription_revenue.paid)} sub={`معلّق ${egp(x.subscription_revenue.pending)}`} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between"><h3 className="font-bold">أنشط الصيدليات</h3><button className="text-sm text-brand" onClick={() => downloadCsv(`pharmacies-${from}-${to}.csv`, [["الصيدلية", "الطلبات", "المكتملة", "نسبة الإتمام", "متوسط الرد"], ...x.most_active_pharmacies.map((p) => [p.name, p.orders, p.completed, p.completion_rate, p.avg_response_min])])}>CSV</button></div>
              <Table head={["الصيدلية", "الطلبات", "الإتمام", "الرد"]} minWidth={420}>{x.most_active_pharmacies.map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{p.orders}</td><td>{p.completion_rate ?? "—"}%</td><td>{p.avg_response_min ?? "—"} د</td></tr>)}</Table>
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="font-bold">الأكثر طلبًا</h3>
              <Table head={["المنتج", "الكمية", "الطلبات"]} minWidth={360}>{x.top_products.map((p, i) => <tr key={i}><td>{p.name} <span className="text-xs text-muted">{p.strength}</span></td><td className="num">{p.qty}</td><td className="num">{p.orders}</td></tr>)}</Table>
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="font-bold">موثوقية المخزون</h3>
              <p className="text-xs text-muted">نسبة المنتجات التي أكدت الصيدلية توفرها عند القبول من بين المنتجات التي ظهرت متوفرة للعميل.</p>
              <Table head={["الصيدلية", "تحديثات", "سطور طلبات", "الموثوقية"]} minWidth={420}>{x.inventory_reliability.map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{p.updates}</td><td className="num">{p.lines_checked}</td><td>{p.reliability != null ? `${p.reliability}%` : "—"}</td></tr>)}</Table>
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="font-bold">الطلبات حسب المنطقة</h3>
              <Table head={["المنطقة", "الطلبات"]} minWidth={300}>{x.orders_by_area.map((r) => <tr key={r.area}><td>{r.area}</td><td className="num">{r.orders}</td></tr>)}</Table>
              <h3 className="mt-2 font-bold">الإيراد الشهري حسب الباقة</h3>
              <Table head={["الباقة", "صيدليات", "إيراد شهري"]} minWidth={300}>{x.subscription_revenue.by_plan.map((r) => <tr key={r.plan}><td>{r.plan}</td><td className="num">{r.pharmacies}</td><td className="num">{egp(r.mrr)}</td></tr>)}</Table>
            </section>
          </div>
        </>
      )}
    </>
  );
}

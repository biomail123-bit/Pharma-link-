"use client";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { egp, timeAgo } from "@/lib/format";
import { Kpi, PageHead, Table } from "@/components/staff-shell";
import { Badge, Card, ErrorBox, Loading } from "@/components/ui";

type D = {
  pharmacies_total: number; pharmacies_active: number; pharmacies_pending: number; pharmacies_suspended: number; customers: number;
  orders_today: number; orders_total: number; orders_pending: number; orders_in_progress: number; orders_completed: number; orders_cancelled: number;
  complaints_open: number; products_pending: number; mrr: number; subs_trial: number; subs_expiring_14d: number; paid_this_month: number;
  inventory_fresh: number; inventory_recent: number; inventory_stale: number;
  daily_orders: { day: string; orders: number; completed: number }[];
  pharmacy_activity: { id: string; name_ar: string; status: string; orders_30d: number; completion_rate: number | null; avg_response_min: number | null; last_inventory_update: string | null }[];
};

export default function AdminHome() {
  const d = useLoad(async () => must(await supabase().rpc("admin_dashboard")) as D, []);
  if (d.loading) return <Loading />;
  if (d.error || !d.data) return <ErrorBox onRetry={d.reload}>{d.error}</ErrorBox>;
  const x = d.data;
  const max = Math.max(1, ...x.daily_orders.map((r) => r.orders));
  const invTotal = x.inventory_fresh + x.inventory_recent + x.inventory_stale || 1;
  return (
    <>
      <PageHead title="لوحة التحكم" sub="نظرة عامة على الشبكة" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Kpi label="صيدليات نشطة" value={x.pharmacies_active} sub={`من ${x.pharmacies_total}`} />
        <Kpi label="بانتظار المراجعة" value={x.pharmacies_pending} tone={x.pharmacies_pending ? "warn" : undefined} />
        <Kpi label="طلبات اليوم" value={x.orders_today} sub={`${x.orders_pending} بانتظار رد · ${x.orders_in_progress} جارية`} />
        <Kpi label="العملاء" value={x.customers} />
        <Kpi label="الإيراد الشهري المتكرر" value={egp(x.mrr)} sub={`${x.subs_trial} في التجربة · تحصيل الشهر ${egp(x.paid_this_month)}`} />
        <Kpi label="شكاوى مفتوحة" value={x.complaints_open} tone={x.complaints_open ? "danger" : undefined} sub={`${x.products_pending} منتج بانتظار الاعتماد`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h3 className="mb-3 font-bold">الطلبات اليومية (30 يوم)</h3>
          <div className="flex h-40 items-end gap-[3px]">
            {x.daily_orders.map((r) => (
              <div key={r.day} title={`${r.day}: ${r.orders} طلب · ${r.completed} مكتمل`} className="flex-1 rounded-t bg-brand" style={{ height: `${(r.orders / max) * 100}%`, minHeight: r.orders ? 4 : 1, opacity: r.orders ? 1 : 0.25 }} />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted"><span>{x.daily_orders[0]?.day}</span><span>{x.daily_orders.at(-1)?.day}</span></div>
        </Card>
        <Card className="flex flex-col gap-3">
          <h3 className="font-bold">حداثة المخزون في الشبكة</h3>
          <div className="flex h-4 overflow-hidden rounded-full">
            <div className="bg-ok" style={{ width: `${(x.inventory_fresh / invTotal) * 100}%` }} />
            <div className="bg-[#9fb3ad]" style={{ width: `${(x.inventory_recent / invTotal) * 100}%` }} />
            <div className="bg-[#e3a33b]" style={{ width: `${(x.inventory_stale / invTotal) * 100}%` }} />
          </div>
          <ul className="text-sm">
            <li>محدّث خلال 24 ساعة: <b>{x.inventory_fresh}</b></li>
            <li>خلال الأسبوع: <b>{x.inventory_recent}</b></li>
            <li>أقدم من أسبوع: <b className="text-warn">{x.inventory_stale}</b></li>
          </ul>
        </Card>
      </div>
      <h3 className="font-bold">نشاط الصيدليات</h3>
      <Table head={["الصيدلية", "طلبات 30 يوم", "نسبة الإتمام", "متوسط الرد", "آخر تحديث مخزون"]}>
        {x.pharmacy_activity.map((p) => (
          <tr key={p.id}>
            <td><Link href={`/admin/pharmacies/${p.id}`} className="font-semibold">{p.name_ar}</Link> {p.status !== "active" && <Badge tone="warn">{p.status}</Badge>}</td>
            <td className="num">{p.orders_30d}</td>
            <td>{p.completion_rate != null ? `${p.completion_rate}%` : "—"}</td>
            <td>{p.avg_response_min != null ? `${p.avg_response_min} د` : "—"}</td>
            <td>{timeAgo(p.last_inventory_update)}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}

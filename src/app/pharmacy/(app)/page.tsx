"use client";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { cairoDate } from "@/lib/dates";
import { STATUS_LABEL, STATUS_TONE, dateOnly, egp, timeAgo, type OrderStatus } from "@/lib/format";
import { Kpi, PageHead } from "@/components/staff-shell";
import { Badge, Card, ErrorBox, Loading } from "@/components/ui";

const SUB_LABEL: Record<string, string> = { trial: "تجربة مجانية", active: "مدفوع", past_due: "متأخر السداد", cancelled: "ملغي", expired: "منتهي" };

export default function PharmacyHome() {
  const { ph } = usePharmacy();
  const today = cairoDate();
  const rep = useLoad(async () => must(await supabase().rpc("pharmacy_report", { p_pharmacy: ph.id, p_from: today, p_to: today })) as Record<string, number>, [ph.id, today]);
  const pending = useLoad(async () => must(await supabase().from("orders").select("id, order_number, status, fulfillment, customer_name, total_estimated, created_at").eq("pharmacy_id", ph.id).in("status", ["pending", "accepted", "preparing"]).order("created_at").limit(10)) as { id: string; order_number: string; status: OrderStatus; fulfillment: string; customer_name: string; total_estimated: number; created_at: string }[], [ph.id]);
  const sub = useLoad(async () => must(await supabase().from("pharmacy_subscriptions").select("status, price_monthly, current_period_end, trial_ends_at, subscription_plans(name_ar)").eq("pharmacy_id", ph.id).order("created_at", { ascending: false }).limit(1).maybeSingle()) as unknown as { status: string; price_monthly: number; current_period_end: string; trial_ends_at: string | null; subscription_plans: { name_ar: string } | null } | null, [ph.id]);

  const r = rep.data;
  return (
    <>
      <PageHead title={`أهلًا، ${ph.name_ar}`} sub="ملخص اليوم" />
      {rep.error && <ErrorBox onRetry={rep.reload}>{rep.error}</ErrorBox>}
      {!r ? <Loading /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Kpi label="طلبات جديدة بانتظارك" value={r.pending} tone={r.pending ? "warn" : undefined} />
          <Kpi label="قيد التنفيذ" value={r.in_progress} />
          <Kpi label="تم التسليم اليوم" value={r.completed} tone="ok" />
          <Kpi label="مبيعات اليوم المؤكدة" value={egp(r.revenue_confirmed)} />
          <Kpi label="متوسط وقت الرد" value={r.avg_response_min != null ? `${r.avg_response_min} د` : "—"} />
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="flex flex-col gap-3 md:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">طلبات تحتاج إجراء</h3>
            <Link href="/pharmacy/orders" className="text-sm text-brand">كل الطلبات</Link>
          </div>
          {pending.loading && <Loading />}
          {pending.data?.length === 0 && <p className="text-sm text-muted">لا توجد طلبات مفتوحة الآن.</p>}
          {pending.data?.map((o) => (
            <Link key={o.id} href={`/pharmacy/orders/${o.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3 hover:border-brand/40">
              <div>
                <p className="font-semibold">{o.order_number} · {o.customer_name}</p>
                <p className="text-xs text-muted">{o.fulfillment === "delivery" ? "توصيل" : "استلام"} · {egp(o.total_estimated)} · {timeAgo(o.created_at)}</p>
              </div>
              <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
            </Link>
          ))}
        </Card>
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-2">
            <h3 className="font-bold">المخزون</h3>
            {r && (
              <>
                <p className="text-sm">{r.inventory_total} منتج مسجل</p>
                {r.inventory_stale > 0 ? (
                  <p className="rounded-lg bg-warn-soft p-2 text-sm text-warn">{r.inventory_stale} منتج لم يتحدث منذ أكثر من أسبوع. العملاء يرون تاريخ آخر تحديث.</p>
                ) : <p className="text-sm text-ok">كل المخزون محدّث خلال الأسبوع.</p>}
              </>
            )}
            <Link href="/pharmacy/inventory" className="text-sm font-semibold text-brand">تحديث المخزون</Link>
          </Card>
          <Card className="flex flex-col gap-1 text-sm">
            <h3 className="font-bold">الاشتراك</h3>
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
    </>
  );
}

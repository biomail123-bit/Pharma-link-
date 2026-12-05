"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ReorderButton } from "@/components/reorder-button";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLoad, must } from "@/lib/data";
import { ACTIVE_STATUSES, STATUS_LABEL, STATUS_TONE, dateTime, egp, type OrderStatus } from "@/lib/format";
import { Badge, Card, Empty, ErrorBox, Loading, cx } from "@/components/ui";

type Req = { id: string; request_number: string; status: "open" | "offered"; created_at: string };
type Row = { id: string; order_number: string; status: OrderStatus; fulfillment: string; total_estimated: number; total_confirmed: number | null; created_at: string; pharmacies: { name_ar: string } | null };

export default function OrdersPage() {
  return <Suspense fallback={<Loading />}><OrdersInner /></Suspense>;
}

function OrdersInner() {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState<"active" | "past">(useSearchParams().get("tab") === "past" ? "past" : "active");
  const orders = useLoad(async () => {
    if (!user) return [] as Row[];
    return must(await supabase().from("orders").select("id, order_number, status, fulfillment, total_estimated, total_confirmed, created_at, pharmacies(name_ar)").order("created_at", { ascending: false }).limit(100)) as unknown as Row[];
  }, [user?.id]);

  const reqs = useLoad(async () => {
    if (!user) return [] as Req[];
    return must(await supabase().from("order_requests").select("id, request_number, status, created_at").in("status", ["open", "offered"]).order("created_at", { ascending: false })) as Req[];
  }, [user?.id]);

  const list = (orders.data ?? []).filter((o) => (tab === "active") === ACTIVE_STATUSES.includes(o.status));
  return (
    <main>
      <header className="sticky top-0 z-20 border-b border-line bg-white px-4 pt-3">
        <h1 className="mb-2 text-lg font-bold">طلباتي</h1>
        <div className="flex" role="tablist">
          {(["active", "past"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("flex-1 border-b-2 py-2 text-sm font-semibold", tab === t ? "border-brand text-brand" : "border-transparent text-muted")}>
              {t === "active" ? "الجارية" : "السابقة"}
            </button>
          ))}
        </div>
      </header>
      <div className="flex flex-col gap-2 p-4">
        {(loading || (user && orders.loading)) && <Loading />}
        {!loading && !user && <Empty title="سجّل الدخول لمتابعة طلباتك" action={<Link href="/login?next=/orders" className="font-semibold text-brand">تسجيل الدخول</Link>} />}
        {orders.error && <ErrorBox onRetry={orders.reload}>{orders.error}</ErrorBox>}
        {user && !orders.loading && list.length === 0 && !(tab === "active" && reqs.data?.length) && <Empty title={tab === "active" ? "لا توجد طلبات جارية" : "لا توجد طلبات سابقة"} action={<Link href="/search" className="font-semibold text-brand">ابدأ البحث</Link>} />}
        {tab === "active" && reqs.data?.map((r) => (
          <Link key={r.id} href={`/requests/${r.id}`}>
            <Card className="flex flex-col gap-1 border-brand">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">أقرب صيدلية متاحة</span>
                <Badge tone={r.status === "offered" ? "ok" : "info"}>{r.status === "offered" ? "صيدلية قبلت · وافق" : "بندوّر على صيدلية"}</Badge>
              </div>
              <span className="text-xs text-muted">{r.request_number} · {dateTime(r.created_at)}</span>
            </Card>
          </Link>
        ))}
        {list.map((o) => (
          <Link key={o.id} href={`/orders/${o.id}`}>
            <Card className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">{o.pharmacies?.name_ar}</span>
                <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
              </div>
              <div className="flex justify-between text-xs text-muted">
                <span>{o.order_number} · {o.fulfillment === "delivery" ? "توصيل" : "استلام"} · {dateTime(o.created_at)}</span>
                <span className="num font-semibold text-ink">{egp(o.total_confirmed ?? o.total_estimated)}</span>
              </div>
              {o.status === "delivered" && <div className="mt-1"><ReorderButton orderId={o.id} compact label="اطلب تاني" /></div>}
            </Card>
          </Link>
        ))}
      </div>
    </main>
  );
}

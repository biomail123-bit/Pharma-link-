"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { PAYMENT_LABEL, PAYMENT_STATUS_LABEL, STATUS_LABEL, STATUS_TONE, dateTime, egp, timeAgo, type OrderStatus } from "@/lib/format";
import { Chips, PageHead, Table } from "@/components/staff-shell";
import { Badge, Empty, ErrorBox, Loading, inputCls } from "@/components/ui";

type Row = { id: string; order_number: string; status: OrderStatus; fulfillment: string; customer_name: string; total_estimated: number; total_confirmed: number | null; payment_method: string; payment_status: string; created_at: string };
type Tab = "new" | "active" | "done" | "all";
const TAB_STATUS: Record<Tab, OrderStatus[] | null> = {
  new: ["pending"], active: ["accepted", "preparing", "ready_for_pickup", "out_for_delivery"], done: ["delivered", "rejected", "cancelled"], all: null,
};

export default function PharmacyOrders() {
  const { ph } = usePharmacy();
  const [tab, setTab] = useState<Tab>("new");
  const [q, setQ] = useState("");
  const [day, setDay] = useState("");
  const list = useLoad(async () => {
    let x = supabase().from("orders").select("id, order_number, status, fulfillment, customer_name, total_estimated, total_confirmed, payment_method, payment_status, created_at").eq("pharmacy_id", ph.id);
    const st = TAB_STATUS[tab];
    if (st) x = x.in("status", st);
    if (day) x = x.gte("created_at", `${day}T00:00:00+02:00`).lt("created_at", `${day}T23:59:59.999+02:00`);
    if (q.trim()) x = x.or(`order_number.ilike.%${q.trim().replace(/[%,()]/g, "")}%,customer_name.ilike.%${q.trim().replace(/[%,()]/g, "")}%`);
    return must(await x.order("created_at", { ascending: tab === "new" }).limit(200)) as Row[];
  }, [ph.id, tab, q, day]);

  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(`ph-orders-list-${ph.id}`).on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `pharmacy_id=eq.${ph.id}` }, () => list.reload()).subscribe();
    return () => { sb.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ph.id]);

  return (
    <>
      <PageHead title="الطلبات" sub="الطلبات الجديدة تظهر هنا فورًا مع تنبيه صوتي. لا يتم تأكيد أي طلب للعميل قبل قبولك." />
      <div className="flex flex-wrap items-center gap-2">
        <Chips label="تصفية" value={tab} onChange={setTab} options={[["new", "جديدة"], ["active", "قيد التنفيذ"], ["done", "منتهية"], ["all", "الكل"]]} />
        <input aria-label="بحث" placeholder="رقم الطلب أو اسم العميل" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls + " max-w-60 py-2"} />
        <input aria-label="التاريخ" type="date" value={day} onChange={(e) => setDay(e.target.value)} className={inputCls + " w-auto py-2"} />
      </div>
      {list.error && <ErrorBox onRetry={list.reload}>{list.error}</ErrorBox>}
      {list.loading && !list.data && <Loading />}
      {list.data?.length === 0 && <Empty title={tab === "new" ? "لا توجد طلبات جديدة" : "لا توجد طلبات"} />}
      {!!list.data?.length && (
        <Table head={["الطلب", "العميل", "النوع", "الإجمالي", "الدفع", "الحالة", "الوقت"]}>
          {list.data.map((o) => (
            <tr key={o.id} className="hover:bg-[#f9fbfa]">
              <td><Link href={`/pharmacy/orders/${o.id}`} className="font-semibold">{o.order_number}</Link></td>
              <td>{o.customer_name}</td>
              <td>{o.fulfillment === "delivery" ? "توصيل" : "استلام"}</td>
              <td className="num">{egp(o.total_confirmed ?? o.total_estimated)}</td>
              <td>{PAYMENT_LABEL[o.payment_method]}<div className="text-xs text-muted">{PAYMENT_STATUS_LABEL[o.payment_status]}</div></td>
              <td><Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge></td>
              <td className="text-xs text-muted" title={dateTime(o.created_at)}>{timeAgo(o.created_at)}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { dateOnly, errText, timeAgo } from "@/lib/format";
import { PageHead, Table } from "@/components/staff-shell";
import { Badge, Empty, ErrorBox, Loading, inputCls } from "@/components/ui";

type C = { id: string; full_name: string | null; phone: string | null; is_active: boolean; created_at: string; orders_count: number; last_order_at: string | null; complaints_count: number };

export default function AdminCustomers() {
  const { isSuper } = useAdmin();
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const list = useLoad(async () => must(await supabase().rpc("admin_customers", { p_query: q.trim() || null, p_limit: 200, p_offset: 0 })) as C[], [q]);
  const toggle = async (c: C) => {
    const reason = c.is_active ? "إيقاف بواسطة الإدارة" : null;
    const { error } = await supabase().from("profiles").update({ is_active: !c.is_active, suspended_reason: reason }).eq("id", c.id);
    if (error) return setErr(errText(error));
    list.reload();
  };
  return (
    <>
      <PageHead title="العملاء" sub="الحساب الموقوف لا يستطيع إنشاء طلبات جديدة." />
      <input aria-label="بحث" placeholder="الاسم أو رقم الموبايل" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls + " max-w-72 py-2"} />
      {err && <ErrorBox>{err}</ErrorBox>}
      {list.loading && <Loading />}
      {list.error && <ErrorBox onRetry={list.reload}>{list.error}</ErrorBox>}
      {list.data?.length === 0 && <Empty title="لا يوجد عملاء" />}
      {!!list.data?.length && (
        <Table head={["العميل", "الموبايل", "تاريخ التسجيل", "الطلبات", "آخر طلب", "الشكاوى", "الحالة", ""]} minWidth={900}>
          {list.data.map((c) => (
            <tr key={c.id}>
              <td className="font-semibold">{c.full_name ?? "—"}</td>
              <td dir="ltr" className="text-right">{c.phone}</td>
              <td>{dateOnly(c.created_at)}</td>
              <td className="num">{c.orders_count}</td>
              <td>{c.last_order_at ? timeAgo(c.last_order_at) : "—"}</td>
              <td className="num">{c.complaints_count}</td>
              <td><Badge tone={c.is_active ? "ok" : "danger"}>{c.is_active ? "نشط" : "موقوف"}</Badge></td>
              <td>{isSuper && <button onClick={() => toggle(c)} className="text-sm text-brand">{c.is_active ? "إيقاف" : "تفعيل"}</button>}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

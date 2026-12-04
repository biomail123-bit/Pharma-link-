"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { dateTime } from "@/lib/format";
import { PageHead, Table } from "@/components/staff-shell";
import { ErrorBox, Loading, inputCls } from "@/components/ui";

type Log = { id: number; actor_id: string | null; action: string; table_name: string; record_id: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; created_at: string };
const TABLES = ["pharmacies", "pharmacy_staff", "pharmacy_subscriptions", "subscription_payments", "subscription_plans", "products", "promotions", "complaints", "platform_admins", "profiles", "areas", "categories", "pharmacy_service_areas"];

function diff(o: Record<string, unknown> | null, n: Record<string, unknown> | null) {
  if (!o || !n) return null;
  return Object.keys(n).filter((k) => k !== "updated_at" && JSON.stringify(o[k]) !== JSON.stringify(n[k])).map((k) => `${k}: ${JSON.stringify(o[k])} → ${JSON.stringify(n[k])}`).join("، ");
}

export default function Audit() {
  const [table, setTable] = useState("");
  const [page, setPage] = useState(0);
  const logs = useLoad(async () => {
    let x = supabase().from("audit_logs").select("id, actor_id, action, table_name, record_id, old_data, new_data, created_at");
    if (table) x = x.eq("table_name", table);
    return must(await x.order("created_at", { ascending: false }).range(page * 100, page * 100 + 99)) as Log[];
  }, [table, page]);
  const actors = useLoad(async () => {
    const ids = [...new Set((logs.data ?? []).map((l) => l.actor_id).filter(Boolean))] as string[];
    if (!ids.length) return {} as Record<string, string>;
    const { data } = await supabase().from("profiles").select("id, full_name, email").in("id", ids);
    return Object.fromEntries((data ?? []).map((p) => [p.id, p.full_name ?? p.email ?? p.id.slice(0, 8)]));
  }, [logs.data]);
  return (
    <>
      <PageHead title="سجل التدقيق" sub="كل تغيير حساس في المنصة مسجل تلقائيًا من قاعدة البيانات ولا يمكن تعديله." />
      <select aria-label="الجدول" value={table} onChange={(e) => { setTable(e.target.value); setPage(0); }} className={inputCls + " w-auto py-2"}><option value="">كل الجداول</option>{TABLES.map((t) => <option key={t}>{t}</option>)}</select>
      {logs.error && <ErrorBox onRetry={logs.reload}>{logs.error}</ErrorBox>}
      {logs.loading && <Loading />}
      {!!logs.data?.length && (
        <Table head={["الوقت", "المستخدم", "الإجراء", "الجدول", "السجل", "التغييرات"]} minWidth={1000}>
          {logs.data.map((l) => (
            <tr key={l.id} className="align-top">
              <td className="whitespace-nowrap text-xs">{dateTime(l.created_at)}</td>
              <td className="text-xs">{l.actor_id ? actors.data?.[l.actor_id] ?? l.actor_id.slice(0, 8) : "النظام"}</td>
              <td>{l.action}</td><td>{l.table_name}</td>
              <td dir="ltr" className="text-right text-xs">{l.record_id?.slice(0, 8)}</td>
              <td dir="ltr" className="max-w-md break-all text-left text-[11px] text-muted">{l.action === "UPDATE" ? diff(l.old_data, l.new_data) : ""}</td>
            </tr>
          ))}
        </Table>
      )}
      <div className="flex gap-4 text-sm">
        {page > 0 && <button onClick={() => setPage(page - 1)} className="text-brand">الأحدث</button>}
        {logs.data?.length === 100 && <button onClick={() => setPage(page + 1)} className="text-brand">الأقدم</button>}
      </div>
    </>
  );
}

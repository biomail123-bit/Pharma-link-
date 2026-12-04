"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { dateTime, errText } from "@/lib/format";
import { Chips, PageHead } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Loading, inputCls } from "@/components/ui";

type C = { id: string; subject: string; body: string; status: string; admin_notes: string | null; created_at: string; customer_id: string; order_id: string | null; orders: { order_number: string } | null; pharmacies: { name_ar: string } | null };
const L: Record<string, string> = { open: "مفتوحة", in_review: "قيد المراجعة", resolved: "تم الحل", closed: "مغلقة" };

export default function AdminComplaints() {
  const { userId } = useAdmin();
  const [st, setSt] = useState<"open" | "in_review" | "resolved" | "closed" | "all">("open");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const list = useLoad(async () => {
    let x = supabase().from("complaints").select("id, subject, body, status, admin_notes, created_at, customer_id, order_id, orders(order_number), pharmacies(name_ar)");
    if (st !== "all") x = x.eq("status", st);
    return must(await x.order("created_at", { ascending: false }).limit(200)) as unknown as C[];
  }, [st]);
  const update = async (c: C, status: string) => {
    const { error } = await supabase().from("complaints").update({ status, admin_notes: (notes[c.id] ?? c.admin_notes ?? "").trim() || null, handled_by: userId }).eq("id", c.id);
    if (error) return setErr(errText(error));
    list.reload();
  };
  return (
    <>
      <PageHead title="الشكاوى" sub="شكاوى العملاء على الطلبات والصيدليات" />
      <Chips label="الحالة" value={st} onChange={setSt} options={[["open", "مفتوحة"], ["in_review", "قيد المراجعة"], ["resolved", "تم الحل"], ["closed", "مغلقة"], ["all", "الكل"]]} />
      {err && <ErrorBox>{err}</ErrorBox>}
      {list.loading && <Loading />}
      {list.data?.length === 0 && <Empty title="لا توجد شكاوى" />}
      {list.data?.map((c) => (
        <Card key={c.id} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">{c.subject}</p>
            <Badge tone={c.status === "open" ? "danger" : c.status === "in_review" ? "warn" : "ok"}>{L[c.status]}</Badge>
          </div>
          <p className="text-xs text-muted">{dateTime(c.created_at)}{c.orders && ` · طلب ${c.orders.order_number}`}{c.pharmacies && ` · ${c.pharmacies.name_ar}`}</p>
          <p className="whitespace-pre-wrap text-sm">{c.body}</p>
          <textarea aria-label="ملاحظات الإدارة" rows={2} placeholder="ملاحظات داخلية" value={notes[c.id] ?? c.admin_notes ?? ""} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} className={inputCls} />
          <div className="flex flex-wrap gap-2">
            {c.status !== "in_review" && <Button variant="secondary" className="py-2" onClick={() => update(c, "in_review")}>قيد المراجعة</Button>}
            {c.status !== "resolved" && <Button className="py-2" onClick={() => update(c, "resolved")}>تم الحل</Button>}
            {c.status !== "closed" && <Button variant="secondary" className="py-2" onClick={() => update(c, "closed")}>إغلاق</Button>}
          </div>
        </Card>
      ))}
    </>
  );
}

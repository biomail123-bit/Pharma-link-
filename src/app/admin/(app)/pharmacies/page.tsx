"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAreas } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { PHARMACY_STATUS_LABEL } from "@/lib/pharmacy";
import { dateOnly } from "@/lib/format";
import { Chips, PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

type Row = { id: string; name_ar: string; license_number: string | null; phone: string; status: string; created_at: string; is_demo: boolean; rating_avg: number; rating_count: number; areas: { name_ar: string } | null };
const TONE: Record<string, "ok" | "warn" | "danger" | "neutral"> = { active: "ok", pending: "warn", suspended: "danger", rejected: "neutral" };

export default function AdminPharmacies() {
  const { isSuper } = useAdmin();
  const router = useRouter();
  const { areas } = useAreas();
  const [st, setSt] = useState<"all" | "pending" | "active" | "suspended" | "rejected">("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name_ar: "", license_number: "", phone: "", area_id: "", address_line: "", owner_name: "", owner_email: "", owner_password: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const list = useLoad(async () => {
    let x = supabase().from("pharmacies").select("id, name_ar, license_number, phone, status, created_at, is_demo, rating_avg, rating_count, areas!pharmacies_area_id_fkey(name_ar)");
    if (st !== "all") x = x.eq("status", st);
    const t = q.trim().replace(/[%,()]/g, "");
    if (t) x = x.or(`name_ar.ilike.%${t}%,license_number.ilike.%${t}%,phone.ilike.%${t}%`);
    return must(await x.order("created_at", { ascending: false }).limit(500)) as unknown as Row[];
  }, [st, q]);

  const create = async () => {
    setBusy(true); setErr(null);
    const r = await fetch("/api/admin/pharmacies", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "حدث خطأ");
    router.push(`/admin/pharmacies/${j.id}`);
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <PageHead title="الصيدليات" sub="مراجعة طلبات الانضمام، التفعيل والإيقاف، والأداء" action={isSuper && <Button onClick={() => setOpen(!open)}>+ إضافة صيدلية يدويًا</Button>} />
      {open && (
        <Card className="grid gap-3 md:grid-cols-4">
          <Field label="اسم الصيدلية" id="a"><input id="a" value={f.name_ar} onChange={set("name_ar")} className={inputCls} /></Field>
          <Field label="رقم الترخيص" id="b"><input id="b" value={f.license_number} onChange={set("license_number")} className={inputCls} /></Field>
          <Field label="الهاتف" id="c"><input id="c" dir="ltr" value={f.phone} onChange={set("phone")} className={inputCls} /></Field>
          <Field label="المنطقة" id="d"><select id="d" value={f.area_id} onChange={set("area_id")} className={inputCls}><option value="">اختر</option>{areas?.map((a) => <option key={a.id} value={a.id}>{a.name} – {a.city}</option>)}</select></Field>
          <div className="md:col-span-2"><Field label="العنوان" id="e"><input id="e" value={f.address_line} onChange={set("address_line")} className={inputCls} /></Field></div>
          <Field label="اسم المالك" id="g"><input id="g" value={f.owner_name} onChange={set("owner_name")} className={inputCls} /></Field>
          <Field label="بريد المالك (للدخول)" id="h"><input id="h" dir="ltr" type="email" value={f.owner_email} onChange={set("owner_email")} className={inputCls} /></Field>
          <Field label="كلمة مرور مبدئية" id="i"><input id="i" dir="ltr" value={f.owner_password} onChange={set("owner_password")} className={inputCls} /></Field>
          {err && <div className="md:col-span-4"><ErrorBox>{err}</ErrorBox></div>}
          <div className="flex gap-2 md:col-span-4"><Button busy={busy} onClick={create}>إنشاء (بحالة بانتظار المراجعة)</Button><Button variant="secondary" onClick={() => setOpen(false)}>إلغاء</Button></div>
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="بحث" placeholder="الاسم أو الترخيص أو الهاتف" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls + " max-w-72 py-2"} />
        <Chips label="الحالة" value={st} onChange={setSt} options={[["all", "الكل"], ["pending", "بانتظار المراجعة"], ["active", "نشطة"], ["suspended", "موقوفة"], ["rejected", "مرفوضة"]]} />
      </div>
      {list.loading && <Loading />}
      {list.error && <ErrorBox onRetry={list.reload}>{list.error}</ErrorBox>}
      {list.data?.length === 0 && <Empty title="لا توجد صيدليات" />}
      {!!list.data?.length && (
        <Table head={["الصيدلية", "المنطقة", "الترخيص", "الهاتف", "التقييم", "تاريخ التسجيل", "الحالة"]}>
          {list.data.map((p) => (
            <tr key={p.id}>
              <td><Link href={`/admin/pharmacies/${p.id}`} className="font-semibold">{p.name_ar}</Link> {p.is_demo && <Badge>تجريبي</Badge>}</td>
              <td>{p.areas?.name_ar}</td>
              <td>{p.license_number}</td>
              <td dir="ltr" className="text-right">{p.phone}</td>
              <td>{p.rating_count ? `${Number(p.rating_avg).toFixed(1)} (${p.rating_count})` : "—"}</td>
              <td>{dateOnly(p.created_at)}</td>
              <td><Badge tone={TONE[p.status]}>{PHARMACY_STATUS_LABEL[p.status]}</Badge></td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

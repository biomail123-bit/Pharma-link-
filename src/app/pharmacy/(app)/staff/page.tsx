"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { errText } from "@/lib/format";
import { PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

type Staff = { user_id: string; role: "owner" | "manager" | "staff"; is_active: boolean; profiles: { full_name: string | null; email: string | null; phone: string | null } | null };
const ROLE: Record<string, string> = { owner: "المالك", manager: "مدير", staff: "موظف" };

export default function StaffPage() {
  const { ph, isManager, roles } = usePharmacy();
  const list = useLoad(async () => must(await supabase().from("pharmacy_staff").select("user_id, role, is_active, profiles(full_name, email, phone)").eq("pharmacy_id", ph.id).order("created_at")) as unknown as Staff[], [ph.id]);
  const [f, setF] = useState({ full_name: "", email: "", password: "", role: "staff" });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!isManager) return <Empty title="هذه الصفحة للمالك أو المدير فقط" />;

  const add = async () => {
    setBusy(true); setErr(null);
    const res = await fetch("/api/pharmacy/staff", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pharmacy_id: ph.id, ...f }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(j.error ?? "حدث خطأ");
    setOpen(false); setF({ full_name: "", email: "", password: "", role: "staff" }); list.reload();
  };
  const update = async (s: Staff, patch: Partial<Pick<Staff, "role" | "is_active">>) => {
    const { error } = await supabase().from("pharmacy_staff").update(patch).eq("pharmacy_id", ph.id).eq("user_id", s.user_id);
    if (error) setErr(errText(error));
    list.reload();
  };

  return (
    <>
      <PageHead title="الموظفين" sub="كل موظف له حساب دخول خاص. الموظف يدير الطلبات والمخزون، والمدير يعدّل الإعدادات والموظفين أيضًا." action={<Button onClick={() => setOpen(!open)}>+ إضافة موظف</Button>} />
      {open && (
        <Card className="grid gap-3 md:grid-cols-4">
          <Field label="الاسم" id="n"><input id="n" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} className={inputCls} /></Field>
          <Field label="البريد (للدخول)" id="e"><input id="e" type="email" dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inputCls} /></Field>
          <Field label="كلمة مرور مبدئية" id="p" hint="8 أحرف على الأقل، يغيرها الموظف لاحقًا"><input id="p" type="text" dir="ltr" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className={inputCls} /></Field>
          <Field label="الدور" id="r"><select id="r" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className={inputCls}><option value="staff">موظف</option><option value="manager">مدير</option></select></Field>
          <div className="flex gap-2 md:col-span-4"><Button busy={busy} onClick={add}>إنشاء الحساب</Button><Button variant="secondary" onClick={() => setOpen(false)}>إلغاء</Button></div>
        </Card>
      )}
      {err && <ErrorBox>{err}</ErrorBox>}
      {list.loading && <Loading />}
      {!!list.data?.length && (
        <Table head={["الاسم", "البريد / الهاتف", "الدور", "الحالة", ""]} minWidth={640}>
          {list.data.map((s) => (
            <tr key={s.user_id}>
              <td className="font-semibold">{s.profiles?.full_name ?? "—"}{s.user_id === roles.user_id && <span className="text-xs text-muted"> (أنت)</span>}</td>
              <td dir="ltr" className="text-right text-xs">{s.profiles?.email ?? s.profiles?.phone ?? "—"}</td>
              <td>{s.role === "owner" || s.user_id === roles.user_id ? ROLE[s.role] : (
                <select aria-label="الدور" value={s.role} onChange={(e) => update(s, { role: e.target.value as Staff["role"] })} className="rounded-lg border border-[#cfd9d5] px-2 py-1"><option value="staff">موظف</option><option value="manager">مدير</option></select>
              )}</td>
              <td><Badge tone={s.is_active ? "ok" : "neutral"}>{s.is_active ? "نشط" : "موقوف"}</Badge></td>
              <td>{s.role !== "owner" && s.user_id !== roles.user_id && <button onClick={() => update(s, { is_active: !s.is_active })} className="text-sm text-brand">{s.is_active ? "إيقاف" : "تفعيل"}</button>}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

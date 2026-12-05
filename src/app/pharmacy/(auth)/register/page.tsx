"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAreas } from "@/lib/area";
import { errText, normalizeEgPhone } from "@/lib/format";
import { Button, ErrorBox, Field, inputCls } from "@/components/ui";
import { BrandLogo } from "@/components/brand";

export default function RegisterPharmacy() {
  const router = useRouter();
  const { areas } = useAreas();
  const [f, setF] = useState({ owner: "", email: "", password: "", name: "", license: "", phone: "", area: "", address: "", agree: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });

  const submit = async () => {
    const phone = normalizeEgPhone(f.phone) ?? (/^0\d{8,9}$/.test(f.phone.trim()) ? f.phone.trim() : null);
    if (f.owner.trim().length < 3) return setErr("اكتب اسم الصيدلي المسؤول");
    if (f.password.length < 8) return setErr("كلمة المرور 8 أحرف على الأقل");
    if (f.name.trim().length < 3) return setErr("اكتب اسم الصيدلية");
    if (!f.license.trim()) return setErr("رقم الترخيص مطلوب");
    if (!phone) return setErr("رقم هاتف الصيدلية غير صحيح");
    if (!f.area) return setErr("اختر المنطقة");
    if (f.address.trim().length < 5) return setErr("اكتب عنوان الصيدلية");
    if (!f.agree) return setErr("يجب الموافقة على الشروط");
    setBusy(true); setErr(null);
    const sb = supabase();
    let { data: u } = await sb.auth.getUser();
    if (!u.user) {
      const { data, error } = await sb.auth.signUp({ email: f.email.trim(), password: f.password, options: { data: { full_name: f.owner.trim() } } });
      if (error) { setBusy(false); return setErr(/registered/i.test(error.message) ? "هذا البريد مسجل بالفعل، سجّل الدخول أولًا" : errText(error)); }
      if (!data.session) { setBusy(false); return setErr("أرسلنا رسالة تأكيد إلى بريدك. أكّد البريد ثم سجّل الدخول لإكمال التسجيل."); }
      u = { user: data.user! };
    }
    const { error } = await sb.rpc("register_pharmacy", { p_name: f.name.trim(), p_license: f.license.trim(), p_phone: phone, p_area: Number(f.area), p_address: f.address.trim(), p_owner_name: f.owner.trim() });
    setBusy(false);
    if (error) return setErr(errText(error));
    router.replace("/pharmacy");
  };

  return (
    <main className="min-h-screen bg-ground p-4">
      <div className="mx-auto max-w-lg rounded-2xl border border-line bg-white p-6">
        <div className="mb-3"><BrandLogo width={140} /></div>
        <h1 className="mb-1 text-xl font-bold">سجّل صيدليتك</h1>
        <p className="mb-4 text-sm text-muted">بعد التسجيل تراجع الإدارة بيانات الترخيص وتفعّل الحساب، وتبدأ فترة تجربة مجانية.</p>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-3">
          <h2 className="font-semibold">بيانات الحساب</h2>
          <Field label="اسم الصيدلي المسؤول" id="o"><input id="o" value={f.owner} onChange={set("owner")} className={inputCls} /></Field>
          <Field label="البريد الإلكتروني" id="e"><input id="e" type="email" dir="ltr" value={f.email} onChange={set("email")} className={inputCls} /></Field>
          <Field label="كلمة المرور" id="p" hint="8 أحرف على الأقل"><input id="p" type="password" dir="ltr" autoComplete="new-password" value={f.password} onChange={set("password")} className={inputCls} /></Field>
          <h2 className="mt-2 font-semibold">بيانات الصيدلية</h2>
          <Field label="اسم الصيدلية" id="n"><input id="n" value={f.name} onChange={set("name")} className={inputCls} /></Field>
          <Field label="رقم الترخيص" id="l"><input id="l" value={f.license} onChange={set("license")} className={inputCls} /></Field>
          <Field label="هاتف الصيدلية" id="ph"><input id="ph" dir="ltr" inputMode="tel" value={f.phone} onChange={set("phone")} className={inputCls} /></Field>
          <Field label="المنطقة" id="ar">
            <select id="ar" value={f.area} onChange={set("area")} className={inputCls}>
              <option value="">اختر المنطقة</option>
              {areas?.map((a) => <option key={a.id} value={a.id}>{a.name} – {a.city}</option>)}
            </select>
          </Field>
          <Field label="العنوان" id="ad"><input id="ad" value={f.address} onChange={set("address")} className={inputCls} /></Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={f.agree} onChange={set("agree")} className="mt-1" /> <span>أقر بأن الصيدلية مرخصة وأن البيانات صحيحة، وأوافق على <Link href="/terms" className="text-brand underline">الشروط</Link></span></label>
          {err && <ErrorBox>{err}</ErrorBox>}
          <Button busy={busy} block>إرسال طلب الانضمام</Button>
        </form>
        <p className="mt-4 text-center text-sm">عندك حساب؟ <Link href="/pharmacy/login" className="font-semibold text-brand">سجّل الدخول</Link></p>
      </div>
    </main>
  );
}

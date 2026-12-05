"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { errText } from "@/lib/format";
import { Button, ErrorBox, Field, Loading, inputCls } from "@/components/ui";
import { BrandLogo } from "./brand";

function Inner({ area }: { area: "pharmacy" | "admin" }) {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const home = area === "admin" ? "/admin" : "/pharmacy";
  const dest = next && next.startsWith(home) ? next : home;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const submit = async () => {
    setBusy(true); setErr(null);
    const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
    if (error) { setBusy(false); return setErr(/invalid/i.test(error.message) ? "البريد أو كلمة المرور غير صحيحة" : errText(error)); }
    const { data } = await supabase().rpc("my_roles");
    setBusy(false);
    const ok = area === "admin" ? !!data?.admin_role : (data?.pharmacies?.length ?? 0) > 0;
    if (!ok) {
      await supabase().auth.signOut();
      return setErr(area === "admin" ? "هذا الحساب ليس له صلاحية إدارة المنصة" : "هذا الحساب غير مرتبط بأي صيدلية");
    }
    router.replace(dest);
  };
  const reset = async () => {
    if (!email.trim()) return setErr("اكتب بريدك أولًا");
    const { error } = await supabase().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset-password` });
    if (error) return setErr(errText(error));
    setResetSent(true);
  };

  return (
    <main className="grid min-h-screen place-items-center bg-ground p-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-6">
        <div className="mb-3"><BrandLogo width={150} /></div>
        <h1 className="mb-4 text-xl font-bold">{area === "admin" ? "دخول إدارة المنصة" : "دخول الصيدليات"}</h1>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-3">
          <Field label="البريد الإلكتروني" id="email"><input id="email" type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls + " text-left"} required /></Field>
          <Field label="كلمة المرور" id="pw"><input id="pw" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls + " text-left"} required /></Field>
          {err && <ErrorBox>{err}</ErrorBox>}
          {resetSent && <p className="text-sm text-ok">أرسلنا رابط إعادة تعيين كلمة المرور إلى بريدك.</p>}
          <Button busy={busy} block>دخول</Button>
          <button type="button" onClick={reset} className="text-sm text-muted">نسيت كلمة المرور؟</button>
        </form>
        {area === "pharmacy" && <p className="mt-4 text-center text-sm">صيدلية جديدة؟ <Link href="/pharmacy/register" className="font-semibold text-brand">سجّل صيدليتك</Link></p>}
      </div>
    </main>
  );
}

export function StaffLogin({ area }: { area: "pharmacy" | "admin" }) {
  return <Suspense fallback={<Loading />}><Inner area={area} /></Suspense>;
}

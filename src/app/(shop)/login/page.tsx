"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { errText, normalizeEgPhone, phoneLoginEmail } from "@/lib/format";
import { BrandLogo } from "@/components/brand";
import { BackHeader, Button, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/account";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/account";
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const norm = normalizeEgPhone(phone);

  const signIn = async () => {
    const { error } = await supabase().auth.signInWithPassword({ email: phoneLoginEmail(norm!), password });
    if (error) return setErr(/invalid|credentials/i.test(error.message) ? "رقم الموبايل أو كلمة السر غلط" : errText(error));
    router.replace(safeNext);
  };

  const submit = async () => {
    if (!norm) return setErr("اكتب رقم موبايل مصري صحيح مثل 01012345678");
    if (password.length < 6) return setErr("كلمة السر 6 أحرف على الأقل");
    setBusy(true); setErr(null);
    try {
      if (mode === "signup") {
        if (name.trim().length < 3) return setErr("اكتب اسمك (3 أحرف على الأقل)");
        if (!agree) return setErr("يجب الموافقة على الشروط وسياسة الخصوصية");
        const res = await fetch("/api/customer/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: norm, password, full_name: name.trim() }),
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
        if (!res.ok) return setErr((j.error ?? `تعذر إنشاء الحساب (خطأ ${res.status} من السيرفر)`) + (j.code ? ` — ${j.code}` : ""));
      }
      await signIn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <BackHeader title={mode === "login" ? "تسجيل الدخول" : "حساب جديد"} />
      <div className="flex flex-col gap-4 p-5">
        <BrandLogo width={150} />
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-4">
          <p className="text-sm text-muted">{mode === "login" ? "ادخل برقم موبايلك وكلمة السر." : "اعمل حساب برقم موبايلك وكلمة سر تختارها."}</p>
          <Field label="رقم الموبايل" id="phone">
            <input id="phone" inputMode="tel" autoComplete="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01012345678" className={inputCls + " text-left"} />
          </Field>
          {mode === "signup" && (
            <Field label="الاسم" id="name">
              <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
            </Field>
          )}
          <Field label="كلمة السر" id="password" hint={mode === "signup" ? "6 أحرف على الأقل" : undefined}>
            <input id="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls + " text-left"} />
          </Field>
          {mode === "signup" && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" />
              <span>أوافق على <a href="/terms" target="_blank" className="text-brand underline">الشروط والأحكام</a> و<a href="/privacy" target="_blank" className="text-brand underline">سياسة الخصوصية</a></span>
            </label>
          )}
          {err && <ErrorBox>{err}</ErrorBox>}
          <Button busy={busy} block>{mode === "login" ? "دخول" : "إنشاء الحساب"}</Button>
          <button type="button" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setErr(null); }} className="text-sm text-brand">
            {mode === "login" ? "أول مرة؟ اعمل حساب جديد" : "عندك حساب؟ ادخل"}
          </button>
          {mode === "login" && <p className="text-center text-xs text-muted">نسيت كلمة السر؟ كلم الصيدلية أو خدمة العملاء وهنساعدك.</p>}
        </form>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<Loading />}><LoginInner /></Suspense>;
}

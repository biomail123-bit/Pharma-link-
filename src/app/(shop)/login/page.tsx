"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { errText, normalizeEgPhone } from "@/lib/format";
import { BackHeader, Button, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/account";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/account";
  const [step, setStep] = useState<"phone" | "code" | "name">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const norm = normalizeEgPhone(phone);

  const send = async () => {
    if (!norm) return setErr("اكتب رقم موبايل مصري صحيح مثل 01012345678");
    if (!agree) return setErr("يجب الموافقة على الشروط وسياسة الخصوصية");
    setBusy(true); setErr(null);
    const { error } = await supabase().auth.signInWithOtp({ phone: norm, options: { channel: "sms" } });
    setBusy(false);
    if (error) return setErr(/rate|seconds/i.test(error.message) ? "طلبت الكود أكثر من مرة، انتظر دقيقة ثم حاول مجددًا" : errText(error));
    setStep("code");
  };
  const verify = async () => {
    setBusy(true); setErr(null);
    const { data, error } = await supabase().auth.verifyOtp({ phone: norm!, token: code.trim(), type: "sms" });
    if (error || !data.user) { setBusy(false); return setErr(error && /expired|invalid/i.test(error.message) ? "الكود غير صحيح أو انتهت صلاحيته" : errText(error)); }
    const { data: prof } = await supabase().from("profiles").select("full_name").eq("id", data.user.id).maybeSingle();
    setBusy(false);
    if (!prof?.full_name) return setStep("name");
    router.replace(safeNext);
  };
  const saveName = async () => {
    if (name.trim().length < 3) return setErr("اكتب اسمك (3 أحرف على الأقل)");
    setBusy(true); setErr(null);
    const { data: u } = await supabase().auth.getUser();
    const { error } = await supabase().from("profiles").update({ full_name: name.trim() }).eq("id", u.user!.id);
    setBusy(false);
    if (error) return setErr(errText(error));
    router.replace(safeNext);
  };

  return (
    <main>
      <BackHeader title="تسجيل الدخول" />
      <div className="flex flex-col gap-4 p-5">
        {step === "phone" && (
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex flex-col gap-4">
            <p className="text-sm text-muted">ادخل برقم موبايلك. هنبعتلك كود تأكيد في رسالة SMS. لا نحتاج كلمة سر.</p>
            <Field label="رقم الموبايل" id="phone">
              <input id="phone" inputMode="tel" autoComplete="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01012345678" className={inputCls + " text-left"} />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" />
              <span>أوافق على <a href="/terms" target="_blank" className="text-brand underline">الشروط والأحكام</a> و<a href="/privacy" target="_blank" className="text-brand underline">سياسة الخصوصية</a></span>
            </label>
            {err && <ErrorBox>{err}</ErrorBox>}
            <Button busy={busy} block>إرسال الكود</Button>
          </form>
        )}
        {step === "code" && (
          <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="flex flex-col gap-4">
            <p className="text-sm text-muted">بعتنا كود من 6 أرقام على <span dir="ltr" className="font-semibold">{norm}</span></p>
            <Field label="كود التأكيد" id="code">
              <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={inputCls + " text-center text-xl tracking-[0.5em]"} />
            </Field>
            {err && <ErrorBox>{err}</ErrorBox>}
            <Button busy={busy} block disabled={code.length !== 6}>تأكيد</Button>
            <button type="button" onClick={() => { setStep("phone"); setCode(""); }} className="text-sm text-brand">تغيير الرقم أو إعادة الإرسال</button>
          </form>
        )}
        {step === "name" && (
          <form onSubmit={(e) => { e.preventDefault(); saveName(); }} className="flex flex-col gap-4">
            <p className="text-sm text-muted">أهلًا بك! اكتب اسمك عشان الصيدلية تعرف الطلب باسم مين.</p>
            <Field label="الاسم" id="name">
              <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
            </Field>
            {err && <ErrorBox>{err}</ErrorBox>}
            <Button busy={busy} block>حفظ ومتابعة</Button>
          </form>
        )}
      </div>
    </main>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<Loading />}><LoginInner /></Suspense>;
}

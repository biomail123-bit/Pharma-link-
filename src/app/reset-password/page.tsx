"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { errText } from "@/lib/format";
import { Button, ErrorBox, Field, inputCls } from "@/components/ui";

// Landing page of the password-reset email (Supabase signs the user in from the link).
export default function ResetPassword() {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (pw.length < 8) return setErr("كلمة المرور 8 أحرف على الأقل");
    setBusy(true);
    const { error } = await supabase().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setErr(errText(error));
    const { data } = await supabase().rpc("my_roles");
    router.replace(data?.admin_role ? "/admin" : "/pharmacy");
  };
  return (
    <main className="grid min-h-screen place-items-center bg-ground p-4">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-line bg-white p-6">
        <h1 className="text-xl font-bold">تعيين كلمة مرور جديدة</h1>
        <Field label="كلمة المرور الجديدة" id="pw"><input id="pw" type="password" dir="ltr" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputCls} /></Field>
        {err && <ErrorBox>{err}</ErrorBox>}
        <Button busy={busy} block>حفظ</Button>
      </form>
    </main>
  );
}

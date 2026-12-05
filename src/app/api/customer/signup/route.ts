import { NextResponse } from "next/server";
import { supabaseService } from "@/lib/supabase/server";
import { normalizeEgPhone, phoneLoginEmail } from "@/lib/format";

// Pilot sign-up with phone + password (no SMS code yet). Creates a confirmed account whose login is an
// internal email derived from the phone, and stores the phone on the user and profile.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { phone?: string; password?: string; full_name?: string } | null;
  const phone = normalizeEgPhone(body?.phone ?? "");
  const name = (body?.full_name ?? "").trim();
  const password = body?.password ?? "";
  if (!phone) return NextResponse.json({ error: "اكتب رقم موبايل مصري صحيح مثل 01012345678" }, { status: 400 });
  if (name.length < 3 || name.length > 80) return NextResponse.json({ error: "اكتب اسمك (3 أحرف على الأقل)" }, { status: 400 });
  if (password.length < 6 || password.length > 72) return NextResponse.json({ error: "كلمة السر 6 أحرف على الأقل" }, { status: 400 });

  const admin = supabaseService();
  const { data, error } = await admin.auth.admin.createUser({
    email: phoneLoginEmail(phone),
    phone: phone.replace(/^\+/, ""),
    password,
    email_confirm: true,
    phone_confirm: true,
    user_metadata: { full_name: name },
  });
  if (error || !data.user) {
    const dup = /already|registered|exists|unique/i.test(error?.message ?? "");
    return NextResponse.json({ error: dup ? "الرقم ده عنده حساب بالفعل، ادخل بكلمة السر" : "تعذر إنشاء الحساب، حاول تاني" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

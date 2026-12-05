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

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "إعداد ناقص في السيرفر: مفتاح SUPABASE_SERVICE_ROLE_KEY مش متضاف في Vercel", code: "no_service_key" }, { status: 500 });
  }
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
    if (dup) return NextResponse.json({ error: "الرقم ده عنده حساب بالفعل، ادخل بكلمة السر" }, { status: 400 });
    const msg = error?.message ?? "unknown";
    console.error("customer signup failed", error?.status, error?.code, msg);
    const badKey = /invalid api key|jwt|not allowed|unauthorized|forbidden|signature/i.test(msg) || error?.status === 401 || error?.status === 403;
    return NextResponse.json({
      error: badKey ? "مفتاح SUPABASE_SERVICE_ROLE_KEY في Vercel غلط (لازم يكون service_role أو Secret key مش publishable)" : "تعذر إنشاء الحساب، حاول تاني",
      code: `${error?.status ?? ""} ${error?.code ?? ""} ${msg}`.trim().slice(0, 200),
    }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

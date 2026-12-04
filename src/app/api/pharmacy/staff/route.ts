import { NextResponse } from "next/server";
import { supabaseServer, supabaseService } from "@/lib/supabase/server";

// Creates a login for a pharmacy employee and links it to the pharmacy.
// Only an owner/manager of that pharmacy may call it (checked with the caller's own session + DB helper).
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { pharmacy_id?: string; email?: string; password?: string; full_name?: string; role?: string } | null;
  if (!body?.pharmacy_id || !body.email || !body.password || !body.full_name) return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });
  if (body.password.length < 8) return NextResponse.json({ error: "كلمة المرور 8 أحرف على الأقل" }, { status: 400 });
  const role = body.role === "manager" ? "manager" : "staff";

  const sb = await supabaseServer();
  const { data: me } = await sb.auth.getUser();
  if (!me.user) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  const { data: ok, error: e1 } = await sb.rpc("is_pharmacy_manager", { p_pharmacy: body.pharmacy_id });
  if (e1 || !ok) return NextResponse.json({ error: "غير مصرح" }, { status: 403 });

  const admin = supabaseService();
  const { data: created, error } = await admin.auth.admin.createUser({
    email: body.email.trim().toLowerCase(),
    password: body.password,
    email_confirm: true,
    user_metadata: { full_name: body.full_name.trim() },
  });
  if (error || !created.user) {
    const dup = /already|registered|exists/i.test(error?.message ?? "");
    return NextResponse.json({ error: dup ? "هذا البريد مسجل بالفعل" : "تعذر إنشاء الحساب" }, { status: 400 });
  }
  const { error: e2 } = await admin.from("pharmacy_staff").insert({ pharmacy_id: body.pharmacy_id, user_id: created.user.id, role });
  if (e2) {
    await admin.auth.admin.deleteUser(created.user.id);
    return NextResponse.json({ error: "تعذر ربط الموظف بالصيدلية" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

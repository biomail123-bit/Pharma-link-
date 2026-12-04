import { NextResponse } from "next/server";
import { supabaseServer, supabaseService } from "@/lib/supabase/server";

// Super admin creates a pharmacy together with its owner's login (onboarding done by the platform team).
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Record<string, string> | null;
  const need = ["name_ar", "license_number", "phone", "area_id", "address_line", "owner_name", "owner_email", "owner_password"];
  if (!b || need.some((k) => !String(b[k] ?? "").trim())) return NextResponse.json({ error: "كل الحقول مطلوبة" }, { status: 400 });
  if (b.owner_password.length < 8) return NextResponse.json({ error: "كلمة المرور 8 أحرف على الأقل" }, { status: 400 });

  const sb = await supabaseServer();
  const { data: ok } = await sb.rpc("is_super_admin");
  if (!ok) return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  const { data: me } = await sb.auth.getUser();

  const admin = supabaseService();
  const { data: u, error } = await admin.auth.admin.createUser({
    email: b.owner_email.trim().toLowerCase(), password: b.owner_password, email_confirm: true, user_metadata: { full_name: b.owner_name.trim() },
  });
  if (error || !u.user) return NextResponse.json({ error: /already|registered|exists/i.test(error?.message ?? "") ? "بريد المالك مسجل بالفعل" : "تعذر إنشاء حساب المالك" }, { status: 400 });

  const { data: ph, error: e2 } = await admin.from("pharmacies").insert({
    name_ar: b.name_ar.trim(), license_number: b.license_number.trim(), phone: b.phone.trim(), area_id: Number(b.area_id),
    address_line: b.address_line.trim(), status: "pending", created_by: me.user?.id ?? null,
  }).select("id").single();
  if (e2 || !ph) {
    await admin.auth.admin.deleteUser(u.user.id);
    return NextResponse.json({ error: "تعذر إنشاء الصيدلية" }, { status: 400 });
  }
  await admin.from("pharmacy_staff").insert({ pharmacy_id: ph.id, user_id: u.user.id, role: "owner" });
  return NextResponse.json({ id: ph.id });
}

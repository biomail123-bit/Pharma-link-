"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad } from "@/lib/data";
import { AdminCtx } from "@/lib/admin";
import { StaffShell } from "@/components/staff-shell";
import { ErrorBox, Loading } from "@/components/ui";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const me = useLoad(async () => {
    const { data, error } = await supabase().rpc("my_roles");
    if (error) throw error;
    return data as { user_id: string; admin_role: "super_admin" | "support" | null };
  }, []);
  const counts = useLoad(async () => {
    const sb = supabase();
    const [p, c, pr, promo] = await Promise.all([
      sb.from("pharmacies").select("id", { count: "exact", head: true }).eq("status", "pending"),
      sb.from("complaints").select("id", { count: "exact", head: true }).in("status", ["open", "in_review"]),
      sb.from("products").select("id", { count: "exact", head: true }).eq("status", "pending"),
      sb.from("promotions").select("id", { count: "exact", head: true }).eq("status", "draft"),
    ]);
    return { p: p.count ?? 0, c: c.count ?? 0, pr: pr.count ?? 0, promo: promo.count ?? 0 };
  }, []);

  useEffect(() => {
    if (me.data && !me.data.admin_role) router.replace("/admin/login");
  }, [me.data, router]);

  if (me.loading) return <Loading />;
  if (me.error) return <div className="p-6"><ErrorBox onRetry={me.reload}>{me.error}</ErrorBox></div>;
  if (!me.data?.admin_role) return <Loading />;
  const role = me.data.admin_role;
  const n = counts.data;
  const nav = [
    { href: "/admin", label: "لوحة التحكم", exact: true },
    { href: "/admin/pharmacies", label: "الصيدليات", badge: n?.p },
    { href: "/admin/orders", label: "مراقبة الطلبات" },
    { href: "/admin/customers", label: "العملاء" },
    { href: "/admin/complaints", label: "الشكاوى", badge: n?.c },
    { href: "/admin/catalog", label: "الكتالوج", badge: n?.pr },
    { href: "/admin/subscriptions", label: "الاشتراكات" },
    { href: "/admin/promotions", label: "العروض والإعلانات", badge: n?.promo },
    { href: "/admin/analytics", label: "التحليلات" },
    { href: "/admin/areas", label: "المناطق" },
    { href: "/admin/audit", label: "سجل التدقيق" },
  ];
  return (
    <AdminCtx.Provider value={{ role, isSuper: role === "super_admin", userId: me.data.user_id }}>
      <StaffShell title="إدارة المنصة" subtitle={role === "super_admin" ? "مدير المنصة" : "فريق الدعم (قراءة + الشكاوى)"} nav={nav} loginPath="/admin/login">{children}</StaffShell>
    </AdminCtx.Provider>
  );
}

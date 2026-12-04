"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useLoad } from "@/lib/data";
import { PharmacyCtx, PHARMACY_STATUS_LABEL, selectedPharmacy, type Roles } from "@/lib/pharmacy";
import { StaffShell } from "@/components/staff-shell";
import { Empty, ErrorBox, Loading } from "@/components/ui";

function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.15;
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15);
    });
  } catch {}
}

export default function PharmacyAppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const roles = useLoad(async () => {
    const { data, error } = await supabase().rpc("my_roles");
    if (error) throw error;
    return data as Roles;
  }, []);
  const sel = selectedPharmacy.use();
  const ph = useMemo(() => roles.data?.pharmacies.find((p) => p.id === sel) ?? roles.data?.pharmacies[0] ?? null, [roles.data, sel]);
  const [pending, setPending] = useState<number | null>(null);
  const [nearby, setNearby] = useState<number | null>(null);

  // Nearby requests ("first pharmacy to confirm takes it"): refresh on any new notification and every 20 s.
  useEffect(() => {
    if (!ph || ph.status !== "active") return;
    const sb = supabase();
    let last = -1;
    const count = () => sb.rpc("pharmacy_nearby_requests", { p_pharmacy: ph.id }).then(({ data }) => {
      const n = ((data as { status: string }[] | null) ?? []).filter((r) => r.status === "open").length;
      if (last >= 0 && n > last) beep();
      last = n;
      setNearby(n);
    });
    count();
    const t = setInterval(count, 20000);
    const ch = sb.channel(`ph-notif-${ph.id}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => count()).subscribe();
    return () => { clearInterval(t); sb.removeChannel(ch); };
  }, [ph]);

  useEffect(() => {
    if (!ph || ph.status !== "active") return;
    const sb = supabase();
    const count = () => sb.from("orders").select("id", { count: "exact", head: true }).eq("pharmacy_id", ph.id).eq("status", "pending").then(({ count }) => setPending(count ?? 0));
    count();
    const ch = sb
      .channel(`ph-orders-${ph.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `pharmacy_id=eq.${ph.id}` }, (e) => {
        count();
        if (e.eventType === "INSERT") {
          beep();
          if ("Notification" in window && Notification.permission === "granted") new Notification("طلب جديد", { body: "طلب جديد بانتظار التأكيد", icon: "/icons/icon-192.png" });
        }
      })
      .subscribe();
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    return () => { sb.removeChannel(ch); };
  }, [ph]);

  if (roles.loading) return <Loading />;
  if (roles.error) return <div className="p-6"><ErrorBox onRetry={roles.reload}>{roles.error}</ErrorBox></div>;
  if (!ph) {
    return (
      <main className="mx-auto max-w-md p-6">
        <Empty title="هذا الحساب غير مرتبط بصيدلية" body="سجّل صيدليتك أو اطلب من مالك الصيدلية إضافتك كموظف." action={<div className="flex gap-4"><Link href="/pharmacy/register" className="font-semibold text-brand">سجّل صيدلية</Link><button onClick={async () => { await supabase().auth.signOut(); router.replace("/pharmacy/login"); }} className="text-muted">خروج</button></div>} />
      </main>
    );
  }
  const isManager = ph.role === "owner" || ph.role === "manager";
  const nav = [
    { href: "/pharmacy", label: "الرئيسية", exact: true },
    { href: "/pharmacy/orders", label: "الطلبات", badge: pending },
    { href: "/pharmacy/requests", label: "طلبات قريبة", badge: nearby },
    { href: "/pharmacy/inventory", label: "المخزون والأسعار" },
    { href: "/pharmacy/offers", label: "العروض" },
    { href: "/pharmacy/reports", label: "التقارير" },
    ...(isManager ? [{ href: "/pharmacy/staff", label: "الموظفين" }, { href: "/pharmacy/settings", label: "إعدادات الصيدلية" }] : []),
  ];
  const subtitle = roles.data!.pharmacies.length > 1 ? (
    <select aria-label="اختر الصيدلية" value={ph.id} onChange={(e) => selectedPharmacy.set(e.target.value)} className="mt-1 rounded bg-[#134a41] px-1 text-white">
      {roles.data!.pharmacies.map((p) => <option key={p.id} value={p.id}>{p.name_ar}</option>)}
    </select>
  ) : ph.name_ar;
  const banner = ph.status !== "active" ? (
    <div className={ph.status === "pending" ? "bg-warn-soft px-4 py-2 text-sm text-warn" : "bg-danger-soft px-4 py-2 text-sm text-danger"}>
      حالة الصيدلية: {PHARMACY_STATUS_LABEL[ph.status]}. {ph.status === "pending" ? "يمكنك تجهيز المخزون والإعدادات الآن، ولن تظهر الصيدلية للعملاء قبل التفعيل." : "الصيدلية غير ظاهرة للعملاء. تواصل مع الدعم."}
    </div>
  ) : null;
  return (
    <PharmacyCtx.Provider value={{ ph, roles: roles.data!, isManager }}>
      <StaffShell title={ph.name_ar} subtitle={subtitle} nav={nav} top={banner} loginPath="/pharmacy/login">{children}</StaffShell>
    </PharmacyCtx.Provider>
  );
}

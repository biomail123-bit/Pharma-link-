"use client";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth";

type Notice = { id: number | string; title: string; body: string | null; link: string | null };

/** Shows every new notification for the signed-in customer as a banner, and as a phone notification when allowed. */
export function LiveNotices() {
  const { user } = useAuth();
  const [n, setN] = useState<Notice | null>(null);
  useEffect(() => {
    if (!user) return;
    const sb = supabase();
    const ch = sb
      .channel(`notices-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, (e) => {
        const row = e.new as Notice;
        setN(row);
        try { navigator.vibrate?.(120); } catch {}
        if ("Notification" in window && Notification.permission === "granted" && document.visibilityState !== "visible") {
          try { new Notification(row.title, { body: row.body ?? undefined, icon: "/icons/icon-192.png" }); } catch {}
        }
      })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [user]);
  useEffect(() => {
    if (!n) return;
    const t = setTimeout(() => setN(null), 6000);
    return () => clearTimeout(t);
  }, [n]);
  if (!n) return null;
  const inner = (
    <div className="soft flex items-start gap-3 p-3">
      <span aria-hidden className="text-2xl">🔔</span>
      <div className="min-w-0 flex-1"><p className="font-bold">{n.title}</p>{n.body && <p className="text-sm text-muted">{n.body}</p>}</div>
      <button onClick={(e) => { e.preventDefault(); setN(null); }} aria-label="إغلاق" className="px-1 text-muted">✕</button>
    </div>
  );
  return (
    <div role="status" className="fixed inset-x-0 top-2 z-50 mx-auto max-w-lg px-3">
      {n.link ? <Link href={n.link} onClick={() => setN(null)}>{inner}</Link> : inner}
    </div>
  );
}

const subscribe = () => () => {};
const getPerm = () => ("Notification" in window ? Notification.permission : "unsupported");

/** Small prompt to allow phone notifications for order updates. */
export function EnableNotices() {
  const perm = useSyncExternalStore(subscribe, getPerm, () => "unsupported");
  const [asked, setAsked] = useState(false);
  if (perm !== "default" || asked) return null;
  return (
    <button onClick={() => { setAsked(true); Notification.requestPermission().catch(() => {}); }} className="flex items-center gap-2 rounded-xl bg-brand-soft p-3 text-right text-sm font-semibold text-brand">
      <span aria-hidden>🔔</span> فعّل الإشعارات عشان يوصلك كل تحديث حتى لو قفلت الصفحة
    </button>
  );
}

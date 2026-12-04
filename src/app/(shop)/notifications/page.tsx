"use client";
import Link from "next/link";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLoad, must } from "@/lib/data";
import { timeAgo } from "@/lib/format";
import { BackHeader, Card, Empty, ErrorBox, Loading, cx } from "@/components/ui";

type N = { id: string; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string };

export default function NotificationsPage() {
  const { user, loading } = useAuth();
  const list = useLoad(async () => (user ? (must(await supabase().from("notifications").select("id, title, body, link, is_read, created_at").order("created_at", { ascending: false }).limit(50)) as N[]) : []), [user?.id]);

  useEffect(() => {
    if (!user) return;
    const sb = supabase();
    const ch = sb.channel("my-notifs").on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, () => list.reload()).subscribe();
    return () => { sb.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const markAll = async () => {
    await supabase().from("notifications").update({ is_read: true }).eq("is_read", false);
    list.reload();
  };
  // Only links inside the customer app are followed.
  const safe = (l: string | null) => (l && l.startsWith("/") && !l.startsWith("//") ? l : null);

  return (
    <main>
      <BackHeader title="الإشعارات" href="/account" action={list.data?.some((n) => !n.is_read) ? <button onClick={markAll} className="px-2 text-sm text-brand">تعليم الكل كمقروء</button> : null} />
      <div className="flex flex-col gap-2 p-4">
        {(loading || list.loading) && <Loading />}
        {list.error && <ErrorBox onRetry={list.reload}>{list.error}</ErrorBox>}
        {!loading && !user && <Empty title="سجّل الدخول لعرض الإشعارات" />}
        {user && list.data?.length === 0 && <Empty title="لا توجد إشعارات" />}
        {list.data?.map((n) => {
          const body = (
            <Card className={cx("flex flex-col gap-0.5", !n.is_read && "border-brand/50 bg-brand-soft/40")}>
              <p className="font-semibold">{n.title}</p>
              {n.body && <p className="text-sm text-muted">{n.body}</p>}
              <p className="text-xs text-muted">{timeAgo(n.created_at)}</p>
            </Card>
          );
          const href = safe(n.link);
          return href ? (
            <Link key={n.id} href={href} onClick={() => supabase().from("notifications").update({ is_read: true }).eq("id", n.id).then(() => {})}>{body}</Link>
          ) : <div key={n.id}>{body}</div>;
        })}
      </div>
    </main>
  );
}

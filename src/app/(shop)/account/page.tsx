"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLoad, must } from "@/lib/data";
import { dateOnly, errText } from "@/lib/format";
import { useArea } from "@/lib/area";
import { useFavoriteIds } from "@/lib/favorites";
import { loadPharmacies } from "@/lib/pharmacies";
import { PharmacyCard } from "@/components/pharmacy-card";
import { AddressForm, addressText, type Address } from "@/components/address-form";
import { Badge, Button, Card, Empty, ErrorBox, Loading, inputCls } from "@/components/ui";

const COMPLAINT_LABEL: Record<string, string> = { open: "مفتوحة", in_review: "قيد المراجعة", resolved: "تم الحل", closed: "مغلقة" };

export default function AccountPage() {
  const router = useRouter();
  const { user, profile, loading, reloadProfile } = useAuth();
  const [editName, setEditName] = useState<string | null>(null);
  const [editing, setEditing] = useState<Address | "new" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const addrs = useLoad(async () => (user ? (must(await supabase().from("customer_addresses").select("id, label, area_id, address_line, building, floor, apartment, landmark, is_default, areas(name_ar)").order("created_at")) as unknown as Address[]) : []), [user?.id]);
  const complaints = useLoad(async () => (user ? (must(await supabase().from("complaints").select("id, subject, status, created_at").eq("customer_id", user.id).order("created_at", { ascending: false }).limit(20)) as { id: string; subject: string; status: string; created_at: string }[]) : []), [user?.id]);
  const unread = useLoad(async () => (user ? (await supabase().from("notifications").select("id", { count: "exact", head: true }).eq("is_read", false)).count ?? 0 : 0), [user?.id]);

  if (loading) return <Loading />;
  if (!user) {
    return (
      <main className="p-4">
        <h1 className="mb-4 text-lg font-bold">حسابي</h1>
        <Empty title="سجّل الدخول برقم موبايلك" body="لمتابعة الطلبات وحفظ العناوين." action={<Link href="/login?next=/account" className="mt-2 font-semibold text-brand">تسجيل الدخول</Link>} />
        <Links />
      </main>
    );
  }

  const saveName = async () => {
    if (!editName || editName.trim().length < 3) return setErr("الاسم قصير جدًا");
    const { error } = await supabase().from("profiles").update({ full_name: editName.trim() }).eq("id", user.id);
    if (error) return setErr(errText(error));
    setEditName(null); setErr(null); reloadProfile();
  };
  const makeDefault = async (a: Address) => {
    const sb = supabase();
    await sb.from("customer_addresses").update({ is_default: false }).eq("customer_id", user.id).neq("id", a.id);
    const { error } = await sb.from("customer_addresses").update({ is_default: true }).eq("id", a.id);
    if (error) setErr(errText(error));
    addrs.reload();
  };
  const remove = async (a: Address) => {
    const { error } = await supabase().from("customer_addresses").delete().eq("id", a.id);
    if (error) setErr(errText(error));
    addrs.reload();
  };

  return (
    <main className="flex flex-col gap-4 p-4">
      <h1 className="text-lg font-bold">حسابي</h1>
      <Card className="flex flex-col gap-2">
        {editName === null ? (
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold">{profile?.full_name ?? "بدون اسم"}</p>
              <p dir="ltr" className="text-right text-sm text-muted">{profile?.phone ?? user.phone}</p>
            </div>
            <button onClick={() => setEditName(profile?.full_name ?? "")} className="text-sm text-brand">تعديل الاسم</button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); saveName(); }} className="flex gap-2">
            <input aria-label="الاسم" value={editName} onChange={(e) => setEditName(e.target.value)} className={inputCls} />
            <Button className="py-2">حفظ</Button>
          </form>
        )}
      </Card>
      {err && <ErrorBox>{err}</ErrorBox>}

      <Link href="/notifications"><Card className="flex items-center justify-between"><span>الإشعارات</span>{!!unread.data && <Badge tone="brand">{unread.data}</Badge>}</Card></Link>

      <FavoritesSection userId={user.id} />

      <section className="flex flex-col gap-2">
        <h2 className="font-bold">عناويني</h2>
        {addrs.data?.map((a) =>
          editing !== "new" && editing?.id === a.id ? (
            <Card key={a.id}><AddressForm initial={a} onSaved={() => { setEditing(null); addrs.reload(); }} onCancel={() => setEditing(null)} /></Card>
          ) : (
            <Card key={a.id} className="flex flex-col gap-1 text-sm">
              <div className="flex items-center justify-between"><b>{a.label ?? "عنوان"} · {a.areas?.name_ar}</b>{a.is_default && <Badge tone="info">الافتراضي</Badge>}</div>
              <p className="text-muted">{addressText(a)}</p>
              <div className="flex gap-4 text-brand">
                <button onClick={() => setEditing(a)}>تعديل</button>
                {!a.is_default && <button onClick={() => makeDefault(a)}>اجعله افتراضيًا</button>}
                <button onClick={() => remove(a)} className="text-danger">حذف</button>
              </div>
            </Card>
          ),
        )}
        {editing === "new" ? (
          <Card><AddressForm onSaved={() => { setEditing(null); addrs.reload(); }} onCancel={() => setEditing(null)} /></Card>
        ) : (
          <button onClick={() => setEditing("new")} className="rounded-xl border border-dashed border-brand py-3 text-sm font-semibold text-brand">+ إضافة عنوان</button>
        )}
      </section>

      {!!complaints.data?.length && (
        <section className="flex flex-col gap-2">
          <h2 className="font-bold">شكاواي</h2>
          {complaints.data.map((c) => (
            <Card key={c.id} className="flex items-center justify-between text-sm"><span>{c.subject} <span className="text-xs text-muted">· {dateOnly(c.created_at)}</span></span><Badge>{COMPLAINT_LABEL[c.status] ?? c.status}</Badge></Card>
          ))}
        </section>
      )}

      <Button variant="secondary" onClick={async () => { await supabase().auth.signOut(); router.replace("/"); }}>تسجيل الخروج</Button>
      <Links />
    </main>
  );
}

function FavoritesSection({ userId }: { userId: string }) {
  const area = useArea();
  const fav = useFavoriteIds(userId);
  const ids = [...fav.ids].sort();
  const list = useLoad(() => loadPharmacies(ids), [ids.join(",")]);
  return (
    <section className="flex flex-col gap-2" aria-labelledby="acc-fav-h">
      <div className="flex items-center justify-between">
        <h2 id="acc-fav-h" className="font-bold">صيدلياتي المفضلة ❤️</h2>
        <Link href="/pharmacies" className="text-sm text-brand">+ أضف صيدلية</Link>
      </div>
      {fav.ready && ids.length === 0 && <p className="text-sm text-muted">لسه ما حفظتش صيدليات. دوس على 🤍 جنب أي صيدلية.</p>}
      {(list.data ?? []).map((p) => <PharmacyCard key={p.id} p={p} areaId={area?.id} compact />)}
    </section>
  );
}

function Links() {
  return (
    <nav className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted">
      <Link href="/terms">الشروط والأحكام</Link>
      <Link href="/privacy">الخصوصية</Link>
      <Link href="/pharmacy/register">سجّل صيدليتك</Link>
      <Link href="/pharmacy/login">دخول الصيدليات</Link>
    </nav>
  );
}

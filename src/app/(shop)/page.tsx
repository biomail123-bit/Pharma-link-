"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useArea } from "@/lib/area";
import { useAuth } from "@/lib/auth";
import { useLoad, must } from "@/lib/data";
import { ACTIVE_STATUSES, STATUS_LABEL, STATUS_TONE, egp, type OrderStatus } from "@/lib/format";
import { AreaPicker } from "@/components/area-picker";
import { Badge, Card, IconTile } from "@/components/ui";
import { ReorderButton } from "@/components/reorder-button";
import { OfferCard, type Offer } from "@/components/offer-card";
import { PharmacyCard } from "@/components/pharmacy-card";
import { useFavoriteIds } from "@/lib/favorites";
import { loadPharmacies } from "@/lib/pharmacies";
import { BrandMark } from "@/components/brand";

type Cat = { id: number; name_ar: string; icon: string | null };
const CAT_EMOJI: Record<string, [string, string]> = {
  pill: ["💊", "#e3f1fb"], vitamin: ["🍊", "#fff0d9"], drop: ["🧴", "#fbe7f1"], baby: ["🍼", "#eaf0ff"], care: ["🪥", "#e6f6f1"], kit: ["🩺", "#ece8fb"],
};
const STATUS_EMOJI: Partial<Record<OrderStatus, string>> = { pending: "⏳", accepted: "✅", preparing: "💊", ready_for_pickup: "🏪", out_for_delivery: "🛵" };

export default function Home() {
  const router = useRouter();
  const area = useArea();
  const { user, profile } = useAuth();
  const [q, setQ] = useState("");
  const cats = useLoad(async () => must(await supabase().from("categories").select("id, name_ar, icon").eq("is_active", true).is("parent_id", null).order("sort")) as Cat[], []);
  const offers = useLoad(async () => must(await supabase().rpc("get_offers", { p_area: area?.id ?? null })) as Offer[], [area?.id]);
  const active = useLoad(async () => {
    if (!user) return [];
    return must(
      await supabase().from("orders").select("id, order_number, status, total_estimated, total_confirmed, pharmacies(name_ar)").in("status", ACTIVE_STATUSES).order("created_at", { ascending: false }).limit(3),
    ) as unknown as { id: string; order_number: string; status: OrderStatus; total_estimated: number; total_confirmed: number | null; pharmacies: { name_ar: string } | null }[];
  }, [user?.id]);

  const past = useLoad(async () => {
    if (!user) return [];
    return must(
      await supabase().from("orders").select("id, order_number, created_at, pharmacies(name_ar), order_items(quantity, product_snapshot)").eq("status", "delivered").order("created_at", { ascending: false }).limit(2),
    ) as unknown as { id: string; order_number: string; created_at: string; pharmacies: { name_ar: string } | null; order_items: { quantity: number; product_snapshot: { name_ar?: string } }[] }[];
  }, [user?.id]);
  const fav = useFavoriteIds(user?.id);
  const favIds = [...fav.ids].sort();
  const favs = useLoad(() => loadPharmacies(favIds), [favIds.join(",")]);
  const firstName = profile?.full_name?.split(" ")[0];

  const QUICK: [string, string, string, string][] = [
    ["🛵", "#e6f6f1", "اطلب من أقرب صيدلية", "/search"],
    ["🔁", "#eaf0ff", "اطلب طلب قديم تاني", "/orders?tab=past"],
    ["🏷️", "#fff0d9", "عروض الصيدليات", "/offers"],
    ["🏥", "#fbe7f1", "الصيدليات القريبة", "/pharmacies"],
  ];

  return (
    <main>
      <section className="hero-grad rounded-b-[32px] px-4 pb-6 pt-4 text-white shadow-[0_10px_30px_rgb(11_107_92/0.25)]">
        <div className="mb-4 flex items-center justify-between">
          <span className="flex items-center gap-2 text-lg font-bold"><BrandMark size={28} tile /> فارما لينك</span>
          <AreaPicker />
        </div>
        <h1 className="mb-1 text-xl font-bold">{firstName ? `أهلًا ${firstName} 👋` : "دوّر على دوائك في صيدليات منطقتك"}</h1>
        <p className="mb-4 text-sm text-white/85">قارن السعر والتوفر وآخر تحديث، واطلب توصيل أو استلام.</p>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            router.push(`/search?q=${encodeURIComponent(q.trim())}`);
          }}
          className="flex gap-2 rounded-2xl bg-white p-1.5 shadow-lg"
        >
          <label htmlFor="home-q" className="sr-only">ابحث عن دواء</label>
          <span aria-hidden className="grid w-9 place-items-center text-lg">🔍</span>
          <input id="home-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم الدواء أو المادة الفعالة أو الباركود" className="min-w-0 flex-1 bg-transparent px-1 py-2.5 text-[15px] text-ink outline-none" />
          <button className="rounded-xl bg-brand px-4 font-semibold text-white">بحث</button>
        </form>
      </section>

      <div className="flex flex-col gap-6 px-4 py-5">
        {active.data && active.data.length > 0 && (
          <section aria-labelledby="active-h" className="flex flex-col gap-2">
            <h2 id="active-h" className="font-bold">طلبات جارية</h2>
            {active.data.map((o) => (
              <Link key={o.id} href={`/orders/${o.id}`}>
                <Card className="flex items-center gap-3">
                  <IconTile emoji={STATUS_EMOJI[o.status] ?? "📦"} tint="#e6f6f1" small />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{o.pharmacies?.name_ar}</p>
                    <p className="text-xs text-muted">طلب {o.order_number} · {egp(o.total_confirmed ?? o.total_estimated)}</p>
                  </div>
                  <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                </Card>
              </Link>
            ))}
          </section>
        )}

        <section aria-labelledby="quick-h">
          <h2 id="quick-h" className="mb-2 font-bold">إجراءات سريعة</h2>
          <div className="grid grid-cols-2 gap-3">
            {QUICK.map(([e, tint, label, href]) => (
              <Link key={href} href={href} className="soft flex items-center gap-3 p-3 active:scale-[0.98]">
                <IconTile emoji={e} tint={tint} />
                <span className="text-sm font-semibold leading-snug">{label}</span>
              </Link>
            ))}
          </div>
        </section>

        {user && (
          <section aria-labelledby="fav-h">
            <div className="mb-2 flex items-center justify-between">
              <h2 id="fav-h" className="font-bold">صيدلياتي المفضلة ❤️</h2>
              <Link href="/pharmacies" className="text-sm text-brand">كل الصيدليات</Link>
            </div>
            {favs.data && favs.data.length > 0 ? (
              <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
                {favs.data.map((p) => (
                  <div key={p.id} className="w-[250px] shrink-0 snap-start"><PharmacyCard p={p} areaId={area?.id} compact /></div>
                ))}
              </div>
            ) : (
              fav.ready && favIds.length === 0 && (
                <Link href="/pharmacies" className="soft flex items-center gap-3 p-3 text-sm">
                  <IconTile emoji="🤍" tint="#fbe7f1" small />
                  <span className="flex-1">احفظ صيدليتك اللي بتتعامل معاها عشان تطلب منها بسرعة.</span>
                  <span className="font-semibold text-brand">اختار</span>
                </Link>
              )
            )}
          </section>
        )}

        {past.data && past.data.length > 0 && (
          <section aria-labelledby="again-h" className="flex flex-col gap-2">
            <h2 id="again-h" className="font-bold">اطلب تاني بضغطة 🔁</h2>
            {past.data.map((o) => (
              <Card key={o.id} className="flex items-center gap-3">
                <IconTile emoji="💊" tint="#eaf0ff" small />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{o.order_items.map((i) => i.product_snapshot.name_ar).join("، ")}</p>
                  <p className="text-xs text-muted">{o.pharmacies?.name_ar}</p>
                </div>
                <ReorderButton orderId={o.id} compact label="اطلب تاني" />
              </Card>
            ))}
          </section>
        )}

        <section aria-labelledby="cats-h">
          <h2 id="cats-h" className="mb-2 font-bold">الأقسام</h2>
          <div className="grid grid-cols-3 gap-2">
            {(cats.data ?? []).map((c) => (
              <Link key={c.id} href={`/search?cat=${c.id}`} className="soft flex flex-col items-center gap-2 px-2 py-4 text-center text-[13px] font-medium active:scale-[0.98]">
                <IconTile emoji={(CAT_EMOJI[c.icon ?? ""] ?? ["💊"])[0]} tint={(CAT_EMOJI[c.icon ?? ""] ?? ["", "#e7f2ef"])[1]} />
                {c.name_ar}
              </Link>
            ))}
          </div>
        </section>

        <section aria-labelledby="offers-h">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="offers-h" className="font-bold">عروض الصيدليات</h2>
            <Link href="/offers" className="text-sm text-brand">عرض الكل</Link>
          </div>
          {offers.data && offers.data.length === 0 && <p className="text-sm text-muted">لا توجد عروض حاليًا في منطقتك.</p>}
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {(offers.data ?? []).slice(0, 6).map((o) => (
              <div key={o.id} className="w-[260px] shrink-0 snap-start"><OfferCard o={o} /></div>
            ))}
          </div>
        </section>

        <section aria-labelledby="how-h" className="soft p-4">
          <h2 id="how-h" className="mb-3 font-bold">إزاي بيشتغل؟</h2>
          <ol className="flex flex-col gap-2 text-sm">
            <li><b>1.</b> ابحث عن الدواء وقارن الصيدليات بالسعر والمسافة وآخر تحديث للمخزون.</li>
            <li><b>2.</b> اطلب من صيدلية واحدة: توصيل أو استلام بنفسك.</li>
            <li><b>3.</b> الصيدلية تأكد التوفر والسعر النهائي قبل التجهيز، وتتابع الطلب لحظة بلحظة.</li>
          </ol>
          <p className="mt-3 text-xs text-muted">التوفر لا يكون مؤكدًا إلا بعد قبول الصيدلية للطلب.</p>
        </section>

        <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted">
          <Link href="/terms">الشروط والأحكام</Link>
          <Link href="/privacy">الخصوصية</Link>
          <Link href="/pharmacy/register">سجّل صيدليتك</Link>
          <Link href="/pharmacy/login">دخول الصيدليات</Link>
        </footer>
      </div>
    </main>
  );
}

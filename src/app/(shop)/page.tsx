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
import { Badge, Card } from "@/components/ui";
import { OfferCard, type Offer } from "@/components/offer-card";

type Cat = { id: number; name_ar: string; icon: string | null };

export default function Home() {
  const router = useRouter();
  const area = useArea();
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const cats = useLoad(async () => must(await supabase().from("categories").select("id, name_ar, icon").eq("is_active", true).is("parent_id", null).order("sort")) as Cat[], []);
  const offers = useLoad(async () => must(await supabase().rpc("get_offers", { p_area: area?.id ?? null })) as Offer[], [area?.id]);
  const active = useLoad(async () => {
    if (!user) return [];
    return must(
      await supabase().from("orders").select("id, order_number, status, total_estimated, total_confirmed, pharmacies(name_ar)").in("status", ACTIVE_STATUSES).order("created_at", { ascending: false }).limit(3),
    ) as unknown as { id: string; order_number: string; status: OrderStatus; total_estimated: number; total_confirmed: number | null; pharmacies: { name_ar: string } | null }[];
  }, [user?.id]);

  return (
    <main>
      <section className="bg-brand px-4 pb-6 pt-4 text-white">
        <div className="mb-4 flex items-center justify-between">
          <span className="text-lg font-bold">فارما لينك</span>
          <AreaPicker />
        </div>
        <h1 className="mb-1 text-xl font-bold">دوّر على دوائك في صيدليات منطقتك</h1>
        <p className="mb-4 text-sm text-white/80">قارن السعر والتوفر وآخر تحديث، واطلب توصيل أو استلام.</p>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            router.push(`/search?q=${encodeURIComponent(q.trim())}`);
          }}
          className="flex gap-2"
        >
          <label htmlFor="home-q" className="sr-only">ابحث عن دواء</label>
          <input id="home-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم الدواء أو المادة الفعالة أو الباركود" className="min-w-0 flex-1 rounded-xl bg-white px-3 py-3 text-[15px] text-ink outline-none" />
          <button className="rounded-xl bg-white/15 px-4 font-semibold">بحث</button>
        </form>
      </section>

      <div className="flex flex-col gap-6 px-4 py-5">
        {active.data && active.data.length > 0 && (
          <section aria-labelledby="active-h" className="flex flex-col gap-2">
            <h2 id="active-h" className="font-bold">طلبات جارية</h2>
            {active.data.map((o) => (
              <Link key={o.id} href={`/orders/${o.id}`}>
                <Card className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">{o.pharmacies?.name_ar}</p>
                    <p className="text-xs text-muted">طلب {o.order_number} · {egp(o.total_confirmed ?? o.total_estimated)}</p>
                  </div>
                  <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                </Card>
              </Link>
            ))}
          </section>
        )}

        <section aria-labelledby="cats-h">
          <h2 id="cats-h" className="mb-2 font-bold">الأقسام</h2>
          <div className="grid grid-cols-3 gap-2">
            {(cats.data ?? []).map((c) => (
              <Link key={c.id} href={`/search?cat=${c.id}`} className="rounded-2xl border border-line bg-white px-2 py-4 text-center text-sm font-medium hover:border-brand/40">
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

        <section aria-labelledby="how-h" className="rounded-2xl bg-white p-4 border border-line">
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

"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useArea } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { clearCart, useCart, cartCount } from "@/lib/cart";
import { egp, isOpenNow, timeAgo } from "@/lib/format";
import { deliveryTo, loadPharmacies } from "@/lib/pharmacies";
import { FavoriteButton } from "@/components/favorite-button";
import { OfferCard, type Offer } from "@/components/offer-card";
import { ProductThumb } from "@/components/product-row";
import { QuickAdd } from "@/components/quick-add";
import { Badge, BackHeader, Button, Empty, ErrorBox, IconTile, Loading, Stars, inputCls } from "@/components/ui";

type Row = {
  product_id: string; name_ar: string; name_en: string | null; strength: string | null; dosage_form: string | null; pack_size: string | null;
  image_url: string | null; regulatory_class: string; category_id: number | null; price: number; offer_price: number | null;
  discount_percent: number | null; is_available: boolean; last_updated_at: string;
};
const DAYS: [string, string][] = [["sat", "السبت"], ["sun", "الأحد"], ["mon", "الاتنين"], ["tue", "التلات"], ["wed", "الأربع"], ["thu", "الخميس"], ["fri", "الجمعة"]];

export default function PharmacyStore() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const area = useArea();
  const cart = useCart();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [conflict, setConflict] = useState(false);
  const [hours, setHours] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const ph = useLoad(async () => (await loadPharmacies([id]))[0] ?? null, [id]);
  const offers = useLoad(async () => (must(await supabase().rpc("get_offers", { p_area: null })) as Offer[]).filter((o) => o.pharmacy_id === id), [id]);
  const items = useLoad(async () => must(await supabase().rpc("get_pharmacy_catalog", { p_pharmacy: id, p_query: term || null, p_limit: 100 })) as Row[], [id, term]);

  if (ph.loading && !ph.data) return <><BackHeader title="الصيدلية" /><Loading /></>;
  if (ph.error) return <><BackHeader title="الصيدلية" /><div className="p-4"><ErrorBox onRetry={ph.reload}>{ph.error}</ErrorBox></div></>;
  const p = ph.data;
  if (!p) return <><BackHeader title="الصيدلية" href="/pharmacies" /><div className="p-4"><Empty title="الصيدلية دي مش متاحة حاليًا" action={<Link href="/pharmacies" className="font-semibold text-brand">شوف صيدليات تانية</Link>} /></div></>;

  const open = isOpenNow(p.working_hours, p.is_24h);
  const d = deliveryTo(p, area?.id);
  const pharmacy = { id: p.id, name: p.name_ar };
  const inThisCart = cart.pharmacyId === p.id ? cartCount(cart) : 0;
  const canOrder = p.pickup_enabled || !!d;

  return (
    <main className="pb-6">
      <BackHeader title={p.name_ar} action={<FavoriteButton pharmacyId={p.id} name={p.name_ar} />} />
      <section className="hero-grad mx-4 mt-4 flex flex-col gap-3 rounded-[26px] p-4 text-white shadow-[0_10px_30px_rgb(11_107_92/0.22)]">
        <div className="flex items-center gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white text-3xl shadow">🏥</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold">{p.name_ar}</h2>
            <p className="truncate text-sm text-white/85">{p.areas?.name_ar} · {p.address_line}</p>
            <div className="mt-1 flex items-center gap-1 text-xs text-white/90">
              {p.rating_count > 0 ? <><Stars value={Number(p.rating_avg)} /> <span>{Number(p.rating_avg).toFixed(1)} ({p.rating_count})</span></> : <span>لا توجد تقييمات بعد</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
          {open === true && <span className="rounded-full bg-white/20 px-2.5 py-1">🟢 مفتوح الآن</span>}
          {open === false && <span className="rounded-full bg-white/20 px-2.5 py-1">🔴 مغلق الآن</span>}
          {p.is_24h && <span className="rounded-full bg-white/20 px-2.5 py-1">🌙 24 ساعة</span>}
          {d && <span className="rounded-full bg-white/20 px-2.5 py-1">🛵 {d.eta} دقيقة</span>}
          {d && <span className="rounded-full bg-white/20 px-2.5 py-1">💵 توصيل {d.fee ? egp(d.fee) : "مجاني"}</span>}
          {d?.freeMin != null && <span className="rounded-full bg-white/20 px-2.5 py-1">🎁 مجاني فوق {egp(d.freeMin)}</span>}
          {p.pickup_enabled && <span className="rounded-full bg-white/20 px-2.5 py-1">🏪 استلام من الصيدلية</span>}
        </div>
      </section>

      <div className="flex flex-col gap-5 px-4 pt-4">
        <section className="soft flex flex-col gap-2 p-4 text-sm" aria-label="طريقة الطلب">
          <p className="font-bold">اطلب من الصيدلية دي</p>
          <ul className="flex flex-col gap-1 text-muted">
            <li>🏪 {p.pickup_enabled ? "استلام بنفسك من الصيدلية متاح" : "الاستلام من الصيدلية غير متاح"}</li>
            <li>🛵 {!p.delivery_enabled ? "الصيدلية دي مش بتوصّل" : d ? `بتوصّل لـ ${area?.name} خلال ${d.eta} دقيقة تقريبًا` : area ? `مش بتوصّل لـ ${area.name}` : "اختار منطقتك عشان تعرف التوصيل"}</li>
            {p.delivery_notes && <li>📝 {p.delivery_notes}</li>}
          </ul>
          <p className="text-xs text-muted">ضيف الأصناف بعلامة + وبعدين اختار توصيل أو استلام من السلة. الصيدلية بتأكد التوفر والسعر قبل التجهيز.</p>
          <div className="flex flex-wrap gap-2">
            <a href={`tel:${p.phone}`} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold">📞 اتصال</a>
            {p.whatsapp && <a href={`https://wa.me/${p.whatsapp.replace(/\D/g, "").replace(/^0/, "20")}`} target="_blank" rel="noreferrer" className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold">💬 واتساب</a>}
            {!p.is_24h && Object.keys(p.working_hours ?? {}).length > 0 && (
              <button onClick={() => setHours((h) => !h)} aria-expanded={hours} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold">🕒 مواعيد العمل</button>
            )}
          </div>
          {hours && (
            <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
              {DAYS.map(([k, label]) => {
                const h = p.working_hours[k];
                return <li key={k} className="flex justify-between"><span>{label}</span><span className="num">{h ? `${h.open} - ${h.close}` : "مغلق"}</span></li>;
              })}
            </ul>
          )}
        </section>

        {offers.data && offers.data.length > 0 && (
          <section aria-labelledby="ph-offers-h">
            <h2 id="ph-offers-h" className="mb-2 font-bold">عروض الصيدلية 🏷️</h2>
            <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
              {offers.data.map((o) => <div key={o.id} className="w-[250px] shrink-0 snap-start"><OfferCard o={o} /></div>)}
            </div>
          </section>
        )}

        <section aria-labelledby="ph-items-h" className="flex flex-col gap-2">
          <h2 id="ph-items-h" className="font-bold">أصناف الصيدلية 💊</h2>
          <label className="sr-only" htmlFor="ph-q">ابحث في الصيدلية</label>
          <input id="ph-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 ابحث في أصناف الصيدلية" className={inputCls} />
          {items.error && <ErrorBox onRetry={items.reload}>{items.error}</ErrorBox>}
          {items.loading && !items.data && <Loading />}
          {items.data && items.data.length === 0 && <Empty title={term ? "مفيش نتيجة في الصيدلية دي" : "الصيدلية لسه ما سجّلتش أصناف"} />}
          {(items.data ?? []).map((r) => {
            const price = Number(r.offer_price ?? r.price);
            return (
              <Link key={r.product_id} href={`/product/${r.product_id}`} className={"soft flex items-center gap-3 p-3" + (r.is_available ? "" : " opacity-60")}>
                <ProductThumb url={r.image_url} name={r.name_ar} regulatoryClass={r.regulatory_class} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{r.name_ar}</p>
                  <p className="truncate text-xs text-muted">{[r.strength, r.dosage_form, r.pack_size].filter(Boolean).join(" · ")}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {r.is_available ? <Badge tone="ok">متوفر</Badge> : <Badge>غير متوفر حاليًا</Badge>}
                    {r.regulatory_class === "prescription" && <Badge tone="warn">بروشتة</Badge>}
                    {r.discount_percent && <Badge tone="brand">خصم {Number(r.discount_percent)}%</Badge>}
                    <span className="text-[11px] text-muted">تحديث {timeAgo(r.last_updated_at)}</span>
                  </div>
                </div>
                <div className="text-left">
                  <p className="num font-bold text-brand">{egp(price)}</p>
                  {r.offer_price != null && <s className="num text-[11px] text-muted">{egp(r.price)}</s>}
                </div>
                {r.is_available && canOrder && (
                  <QuickAdd productHref={`/product/${r.product_id}`} pharmacy={pharmacy} onConflict={() => setConflict(true)}
                    item={{ productId: r.product_id, name: r.name_ar, detail: [r.strength, r.pack_size].filter(Boolean).join(" · "), price, regulatoryClass: r.regulatory_class }} />
                )}
              </Link>
            );
          })}
        </section>
      </div>

      {inThisCart > 0 && (
        <div className="sticky bottom-[88px] z-20 px-4 pt-3">
          <Button block onClick={() => router.push("/cart")}>🛒 كمّل الطلب من {p.name_ar} ({inThisCart})</Button>
        </div>
      )}

      {conflict && (
        <div role="dialog" aria-modal="true" aria-labelledby="ph-conflict-h" className="fixed inset-0 z-50 flex items-end bg-black/40 p-4" onClick={() => setConflict(false)}>
          <div className="soft mx-auto w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center gap-2"><IconTile emoji="🛒" tint="#fff0d9" small /><h2 id="ph-conflict-h" className="font-bold">سلتك فيها أصناف من مكان تاني</h2></div>
            <p className="mb-4 text-sm text-muted">كل طلب بيكون من صيدلية واحدة. سلتك الحالية من {cart.pharmacyName ?? "أقرب صيدلية متاحة"}. تفضّيها وتبدأ من {p.name_ar}؟</p>
            <div className="flex gap-2">
              <Button block onClick={() => { clearCart(); setConflict(false); }}>فضّي السلة وابدأ من هنا</Button>
              <Button block variant="secondary" onClick={() => setConflict(false)}>لا</Button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

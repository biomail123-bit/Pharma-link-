"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useArea } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { addToCart, addToCartAny, canAddFrom, useCart } from "@/lib/cart";
import { egp, productLabel, REG_CLASS_LABEL, timeAgo, isOpenNow, FRESHNESS_LABEL, type Freshness } from "@/lib/format";
import { AreaPicker } from "@/components/area-picker";
import { ProductThumb } from "@/components/product-row";
import { FavoriteButton } from "@/components/favorite-button";
import { BackHeader, Badge, Button, Card, Empty, ErrorBox, Loading, Stars, cx } from "@/components/ui";

type Product = { id: string; name_ar: string; name_en: string | null; brand: string | null; manufacturer: string | null; active_ingredient: string | null; strength: string | null; dosage_form: string | null; pack_size: string | null; barcode: string | null; image_url: string | null; regulatory_class: string };
type PharmOffer = {
  pharmacy_id: string; pharmacy_name: string; area_name: string; address_line: string; rating_avg: number; rating_count: number;
  price: number; is_available: boolean; stock_hint: "unavailable" | "unknown" | "low" | "in_stock"; last_updated_at: string; freshness: Freshness;
  pickup_enabled: boolean; delivery_enabled: boolean; delivers_to_area: boolean; delivery_fee: number | null; free_delivery_min: number | null;
  delivery_eta_min: number | null; distance_km: number | null; avg_response_min: number | null; completion_rate: number | null;
  working_hours: Record<string, { open: string; close: string } | null>; is_24h: boolean; is_demo: boolean;
};
type Sort = "price" | "distance" | "fresh" | "rating" | "response";
const SORTS: [Sort, string][] = [["price", "الأقل سعرًا"], ["distance", "الأقرب"], ["fresh", "الأحدث تحديثًا"], ["rating", "الأعلى تقييمًا"], ["response", "الأسرع ردًا"]];
const STOCK: Record<PharmOffer["stock_hint"], [string, "ok" | "warn" | "danger" | "neutral"]> = {
  in_stock: ["متوفر", "ok"], low: ["كمية محدودة", "warn"], unknown: ["متوفر (الكمية غير محددة)", "ok"], unavailable: ["غير متوفر", "danger"],
};
const FRESH_TONE: Record<Freshness, "ok" | "neutral" | "warn"> = { fresh: "ok", recent: "neutral", stale: "warn" };

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const area = useArea();
  const cart = useCart();
  const [sort, setSort] = useState<Sort>("price");
  const [onlyAvail, setOnlyAvail] = useState(true);
  const [mode, setMode] = useState<"any" | "delivery" | "pickup">("any");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PharmOffer | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const product = useLoad(async () => must(await supabase().from("products").select("id, name_ar, name_en, brand, manufacturer, active_ingredient, strength, dosage_form, pack_size, barcode, image_url, regulatory_class").eq("id", id).maybeSingle()) as Product | null, [id]);
  const offers = useLoad(async () => must(await supabase().rpc("get_product_offers", { p_product: id, p_area: area?.id ?? null, p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null })) as PharmOffer[], [id, area?.id, pos?.lat, pos?.lng]);
  const promos = useLoad(async () => must(await supabase().from("promotions").select("pharmacy_id, discount_percent").eq("product_id", id).not("discount_percent", "is", null)) as { pharmacy_id: string; discount_percent: number }[], [id]);

  const discountOf = (ph: string) => {
    const d = (promos.data ?? []).filter((p) => p.pharmacy_id === ph).map((p) => Number(p.discount_percent));
    return d.length ? Math.max(...d) : null;
  };
  const priceOf = (o: PharmOffer) => {
    const d = discountOf(o.pharmacy_id);
    return d ? Math.round(o.price * (100 - d)) / 100 : Number(o.price);
  };

  const list = useMemo(() => {
    let l = (offers.data ?? []).slice();
    if (onlyAvail) l = l.filter((o) => o.is_available);
    if (mode === "delivery") l = l.filter((o) => o.delivers_to_area);
    if (mode === "pickup") l = l.filter((o) => o.pickup_enabled);
    if (onlyOpen) l = l.filter((o) => isOpenNow(o.working_hours, o.is_24h) !== false);
    const by: Record<Sort, (a: PharmOffer, b: PharmOffer) => number> = {
      price: (a, b) => priceOf(a) - priceOf(b),
      distance: (a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9),
      fresh: (a, b) => +new Date(b.last_updated_at) - +new Date(a.last_updated_at),
      rating: (a, b) => Number(b.rating_avg) - Number(a.rating_avg) || b.rating_count - a.rating_count,
      response: (a, b) => (a.avg_response_min ?? 1e9) - (b.avg_response_min ?? 1e9),
    };
    return l.sort((a, b) => Number(b.is_available) - Number(a.is_available) || by[sort](a, b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offers.data, promos.data, onlyAvail, mode, onlyOpen, sort]);

  const askLocation = (s: Sort) => {
    setSort(s);
    if (s !== "distance" || pos) return;
    if (!navigator.geolocation) return setGeoMsg("المتصفح لا يدعم تحديد الموقع");
    setGeoMsg("جارٍ تحديد موقعك…");
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude }); setGeoMsg(null); },
      () => setGeoMsg("لم نتمكن من تحديد موقعك، الترتيب حسب المسافة غير متاح"),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  };

  const p = product.data;
  const doAdd = (o: PharmOffer, force = false) => {
    if (!p) return;
    if (!force && !canAddFrom(o.pharmacy_id)) return setConflict(o);
    addToCart({ id: o.pharmacy_id, name: o.pharmacy_name }, { productId: p.id, name: p.name_ar, detail: productLabel(p), price: priceOf(o), regulatoryClass: p.regulatory_class });
    setConflict(null);
    setAdded(o.pharmacy_id);
  };

  const addAny = () => {
    if (!p) return;
    const prices = (offers.data ?? []).filter((o) => o.is_available).map(priceOf);
    addToCartAny({ productId: p.id, name: p.name_ar, detail: productLabel(p), price: prices.length ? Math.min(...prices) : 0, regulatoryClass: p.regulatory_class });
    setConflict(null);
    router.push("/cart");
  };

  if (product.loading) return <><BackHeader title="المنتج" /><Loading /></>;
  if (product.error) return <><BackHeader title="المنتج" /><div className="p-4"><ErrorBox onRetry={product.reload}>{product.error}</ErrorBox></div></>;
  if (!p) return <><BackHeader title="المنتج" /><div className="p-4"><Empty title="المنتج غير موجود" /></div></>;

  return (
    <main>
      <BackHeader title={p.name_ar} />
      <div className="flex flex-col gap-4 p-4">
        <Card className="flex gap-3">
          <ProductThumb url={p.image_url} name={p.name_ar} regulatoryClass={p.regulatory_class} />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold">{p.name_ar}</h2>
            {p.name_en && <p className="text-sm text-muted" dir="ltr">{p.name_en}</p>}
            <p className="text-sm">{productLabel(p)}</p>
            {p.active_ingredient && <p className="text-xs text-muted">المادة الفعالة: {p.active_ingredient}</p>}
            {(p.brand || p.manufacturer) && <p className="text-xs text-muted">{[p.brand, p.manufacturer].filter(Boolean).join(" · ")}</p>}
            <div className="mt-2 flex flex-wrap gap-1">
              <Badge tone={p.regulatory_class === "prescription" ? "warn" : "neutral"}>{REG_CLASS_LABEL[p.regulatory_class] ?? p.regulatory_class}</Badge>
            </div>
          </div>
        </Card>
        {p.regulatory_class === "prescription" && (
          <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">هذا الدواء يُصرف بروشتة. الصيدلي قد يطلب الاطلاع على الروشتة الأصلية عند الاستلام أو التسليم. لا نطلب رفع الروشتة على التطبيق.</p>
        )}

        <Card className="flex flex-col gap-2 border-brand bg-brand-soft">
          <p className="font-bold text-brand">مش عاوز تختار بنفسك؟</p>
          <p className="text-sm">ابعت الطلب لكل الصيدليات القريبة مرة واحدة. أول صيدلية تأكد التوفر والسعر هتظهرلك باسمها والإجمالي، وإنت توافق بضغطة.</p>
          <Button block onClick={addAny}>اطلبه من أقرب صيدلية متاحة</Button>
        </Card>

        <section aria-labelledby="cmp-h" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 id="cmp-h" className="font-bold">قارن الصيدليات</h2>
            <span className="text-sm text-brand"><AreaPicker compact /></span>
          </div>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="الترتيب">
            {SORTS.map(([k, l]) => (
              <button key={k} onClick={() => askLocation(k)} aria-pressed={sort === k} className={cx("shrink-0 rounded-full border px-3 py-1.5 text-sm", sort === k ? "border-brand bg-brand text-white" : "border-[#cfd9d5] bg-white")}>{l}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={onlyAvail} onChange={(e) => setOnlyAvail(e.target.checked)} /> المتوفر فقط</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> مفتوح الآن</label>
            <select aria-label="طريقة الاستلام" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="rounded-lg border border-[#cfd9d5] bg-white px-2 py-1">
              <option value="any">توصيل أو استلام</option>
              <option value="delivery">يوصل لمنطقتي</option>
              <option value="pickup">استلام من الصيدلية</option>
            </select>
          </div>
          {geoMsg && <p className="text-xs text-muted">{geoMsg}</p>}
          {!area && <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand">اختر منطقتك لمعرفة الصيدليات التي توصل إليك ورسوم التوصيل.</p>}
          {offers.loading && <Loading />}
          {offers.error && <ErrorBox onRetry={offers.reload}>{offers.error}</ErrorBox>}
          {!offers.loading && list.length === 0 && (
            <Empty title="لا توجد صيدلية مطابقة" body={(offers.data?.length ?? 0) > 0 ? "جرّب إزالة بعض الفلاتر." : "هذا المنتج غير مسجل حاليًا في صيدليات المنصة."} />
          )}
          {list.map((o) => {
            const d = discountOf(o.pharmacy_id);
            const open = isOpenNow(o.working_hours, o.is_24h);
            const [stockLabel, stockTone] = STOCK[o.stock_hint];
            return (
              <Card key={o.pharmacy_id} className={cx("flex flex-col gap-2", !o.is_available && "opacity-70")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/pharmacies/${o.pharmacy_id}`} className="font-bold underline-offset-2 hover:underline">{o.pharmacy_name} ‹</Link>
                    <p className="text-xs text-muted">{o.area_name}{o.distance_km != null && ` · ${o.distance_km} كم`}</p>
                    <div className="mt-1 flex items-center gap-1 text-xs text-muted">
                      {o.rating_count > 0 ? <><Stars value={Number(o.rating_avg)} /> <span>({o.rating_count})</span></> : <span>لا توجد تقييمات بعد</span>}
                    </div>
                  </div>
                  <FavoriteButton pharmacyId={o.pharmacy_id} name={o.pharmacy_name} className="h-9 w-9 shrink-0" />
                  <div className="text-left">
                    <p className="num text-lg font-bold text-brand">{egp(priceOf(o))}</p>
                    {d && <p className="text-xs"><s className="text-muted">{egp(o.price)}</s> <Badge tone="brand">-{d}%</Badge></p>}
                  </div>
                </div>
                {o.delivery_enabled && o.delivers_to_area && (
                  <div className="flex flex-wrap gap-1.5 text-xs font-medium">
                    {o.delivery_eta_min && <span className="rounded-full bg-[#eef6f4] px-2.5 py-1">🛵 {o.delivery_eta_min} دقيقة</span>}
                    <span className="rounded-full bg-[#eef6f4] px-2.5 py-1">💵 توصيل {Number(o.delivery_fee) ? egp(o.delivery_fee) : "مجاني"}</span>
                    {o.free_delivery_min && <span className="rounded-full bg-[#fff4e0] px-2.5 py-1">🎁 مجاني فوق {egp(o.free_delivery_min)}</span>}
                    {o.rating_count > 0 && <span className="rounded-full bg-[#fff8e1] px-2.5 py-1">⭐ {Number(o.rating_avg).toFixed(1)}</span>}
                  </div>
                )}
                <div className="flex flex-wrap gap-1">
                  <Badge tone={stockTone}>{stockLabel}</Badge>
                  <Badge tone={FRESH_TONE[o.freshness]}>{FRESHNESS_LABEL[o.freshness]} · {timeAgo(o.last_updated_at)}</Badge>
                  {open === true && <Badge tone="ok">مفتوح الآن</Badge>}
                  {open === false && <Badge tone="danger">مغلق الآن</Badge>}
                  {o.is_demo && <Badge>تجريبي</Badge>}
                </div>
                <ul className="flex flex-col gap-0.5 text-xs text-muted">
                  {o.delivery_enabled ? (
                    o.delivers_to_area ? (
                      <li>توصيل: {Number(o.delivery_fee) ? egp(o.delivery_fee) : "مجاني"}{o.delivery_eta_min && ` · خلال ${o.delivery_eta_min} دقيقة تقريبًا`}{o.free_delivery_min && ` · مجاني فوق ${egp(o.free_delivery_min)}`}</li>
                    ) : <li>لا يوصل إلى {area?.name ?? "منطقتك"}</li>
                  ) : <li>لا يوجد توصيل</li>}
                  <li>{o.pickup_enabled ? "الاستلام من الصيدلية متاح" : "الاستلام من الصيدلية غير متاح"}</li>
                  {o.avg_response_min != null && <li>متوسط الرد على الطلبات: {o.avg_response_min} دقيقة{o.completion_rate != null && ` · نسبة إتمام ${o.completion_rate}%`}</li>}
                </ul>
                {o.freshness === "stale" && o.is_available && <p className="text-xs text-warn">آخر تحديث للمخزون قديم، الصيدلية ستؤكد التوفر عند قبول الطلب.</p>}
                <div className="flex gap-2">
                  {added === o.pharmacy_id && cart.pharmacyId === o.pharmacy_id ? (
                    <Button variant="secondary" block onClick={() => router.push("/cart")}>تمت الإضافة · اذهب للسلة</Button>
                  ) : (
                    <Button block disabled={!o.is_available || (!o.pickup_enabled && !o.delivers_to_area)} onClick={() => doAdd(o)}>أضف للسلة</Button>
                  )}
                </div>
              </Card>
            );
          })}
          <p className="text-xs text-muted">الأسعار والتوفر حسب آخر تحديث من الصيدلية، ويتم تأكيدهما نهائيًا عند قبول الطلب. الترتيب حسب اختيارك فقط ولا يتأثر بالاشتراكات المدفوعة.</p>
        </section>
      </div>

      {conflict && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => setConflict(null)}>
          <div className="w-full max-w-lg rounded-t-3xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-2 text-lg font-bold">السلة فيها منتجات من صيدلية أخرى</h2>
            <p className="mb-4 text-sm text-muted">كل طلب يكون من صيدلية واحدة. سلتك الحالية من {cart.pharmacyName ?? "أقرب صيدلية متاحة"}. هل تريد تفريغها والبدء من {conflict.pharmacy_name}؟</p>
            <div className="flex gap-2">
              <Button block onClick={() => doAdd(conflict, true)}>تفريغ السلة والإضافة</Button>
              <Button block variant="secondary" onClick={() => setConflict(null)}>إلغاء</Button>
            </div>
            <button onClick={addAny} className="mt-3 w-full py-2 text-sm font-semibold text-brand">أو اطلب كل السلة من أقرب صيدلية متاحة</button>
          </div>
        </div>
      )}
    </main>
  );
}

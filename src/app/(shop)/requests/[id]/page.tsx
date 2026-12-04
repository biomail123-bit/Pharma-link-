"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { PAYMENT_LABEL, dateTime, egp, errText, productLabel } from "@/lib/format";
import { BackHeader, Badge, Button, Card, Empty, ErrorBox, Loading, Spinner, Stars } from "@/components/ui";

type Req = {
  id: string; request_number: string; status: "open" | "offered" | "confirmed" | "expired" | "cancelled"; fulfillment: "delivery" | "pickup";
  payment_method: string; max_total: number | null; order_id: string | null; expires_at: string; created_at: string;
  order_request_items: { id: string; quantity: number; product_snapshot: Record<string, string | null> }[];
};
type Offer = {
  pharmacy_id: string; name_ar: string; address_line: string; area_name: string; rating_avg: number; rating_count: number;
  items: { item_id: string; is_available: boolean; unit_price: number | null }[];
  subtotal: number; delivery_fee: number; total: number; eta_min: number | null; all_available: boolean;
};

export default function RequestStatusPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const data = useLoad(async () => {
    const sb = supabase();
    const r = must(await sb.from("order_requests").select("id, request_number, status, fulfillment, payment_method, max_total, order_id, expires_at, created_at, order_request_items(id, quantity, product_snapshot)").eq("id", id).maybeSingle()) as unknown as Req | null;
    if (!r) return { r, offer: null, reach: 0 };
    const [offer, reach] = await Promise.all([
      r.status === "offered" ? sb.rpc("get_request_offer", { p_request: id }) : Promise.resolve({ data: null, error: null }),
      r.status === "open" ? sb.rpc("request_reach", { p_request: id }) : Promise.resolve({ data: 0, error: null }),
    ]);
    return { r, offer: must(offer) as Offer | null, reach: must(reach) as number };
  }, [id]);
  const r = data.data?.r;

  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel(`req-${id}`).on("postgres_changes", { event: "UPDATE", schema: "public", table: "order_requests", filter: `id=eq.${id}` }, () => data.reload()).subscribe();
    const t = setInterval(() => data.reload(), 30000);
    return () => { sb.removeChannel(ch); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (r?.status === "confirmed" && r.order_id) router.replace(`/orders/${r.order_id}`);
  }, [r?.status, r?.order_id, router]);

  const act = async (key: string, fn: () => PromiseLike<{ data: unknown; error: unknown }>) => {
    setBusy(key); setErr(null);
    const { data: res, error } = await fn();
    setBusy(null);
    if (error) { setErr(errText(error)); return data.reload(); }
    const out = res as { status?: string; order_id?: string } | null;
    if (out?.order_id) return router.replace(`/orders/${out.order_id}`);
    data.reload();
  };

  if (data.loading && !data.data) return <><BackHeader title="طلبك" href="/orders" /><Loading /></>;
  if (data.error) return <><BackHeader title="طلبك" href="/orders" /><div className="p-4"><ErrorBox onRetry={data.reload}>{data.error}</ErrorBox></div></>;
  if (!r) return <><BackHeader title="طلبك" href="/orders" /><div className="p-4"><Empty title="الطلب غير موجود" /></div></>;
  const offer = data.data?.offer;
  const items = r.order_request_items;

  return (
    <main>
      <BackHeader title={`طلب ${r.request_number}`} href="/orders" />
      <div className="flex flex-col gap-4 p-4">
        {r.status === "open" && (
          <Card className="flex flex-col items-center gap-2 py-6 text-center">
            <Spinner />
            <p className="font-bold">بندوّر لك على صيدلية</p>
            <p className="text-sm text-muted">طلبك وصل لـ {data.data?.reach ?? 0} صيدلية قريبة. أول صيدلية تأكد التوفر والسعر هتظهر هنا، وهيوصلك إشعار.</p>
            {r.max_total && <Badge tone="info">تأكيد تلقائي لو الإجمالي ≤ {egp(r.max_total)}</Badge>}
            <p className="text-xs text-muted">الطلب مفتوح لحد {dateTime(r.expires_at)}</p>
          </Card>
        )}

        {r.status === "offered" && offer && (
          <Card className="flex flex-col gap-3 border-brand">
            <div>
              <Badge tone="ok">صيدلية قبلت طلبك</Badge>
              <p className="mt-2 text-lg font-bold">{offer.name_ar}</p>
              <p className="text-xs text-muted">{offer.address_line} · {offer.area_name}</p>
              {offer.rating_count > 0 && <div className="mt-1 flex items-center gap-1 text-xs"><Stars value={Number(offer.rating_avg)} /> ({offer.rating_count})</div>}
            </div>
            <div className="flex flex-col gap-1 text-sm">
              {items.map((i) => {
                const o = offer.items.find((x) => x.item_id === i.id);
                return (
                  <div key={i.id} className="flex justify-between gap-2">
                    <span className={o?.is_available ? "" : "text-muted line-through"}>{i.quantity} × {i.product_snapshot.name_ar}</span>
                    <span className="num">{o?.is_available ? egp(Number(o.unit_price) * i.quantity) : "غير متوفر"}</span>
                  </div>
                );
              })}
              <hr className="my-1 border-line" />
              {r.fulfillment === "delivery" && <div className="flex justify-between"><span>التوصيل{offer.eta_min ? ` (≈ ${offer.eta_min} دقيقة)` : ""}</span><span className="num">{Number(offer.delivery_fee) ? egp(offer.delivery_fee) : "مجاني"}</span></div>}
              <div className="flex justify-between text-base font-bold"><span>الإجمالي النهائي</span><span className="num">{egp(offer.total)}</span></div>
              <p className="text-xs text-muted">الدفع: {PAYMENT_LABEL[r.payment_method]}{r.payment_method !== "cash" ? " · بيظهرلك الرقم بعد الموافقة" : ""}</p>
            </div>
            {!offer.all_available && <p className="rounded-xl bg-warn-soft p-2 text-xs text-warn">بعض المنتجات مش متوفرة في الصيدلية دي. لو وافقت هتاخد المتوفر بس.</p>}
            <Button block busy={busy === "yes"} onClick={() => act("yes", () => supabase().rpc("respond_to_request_offer", { p_request: r.id, p_pharmacy: offer.pharmacy_id, p_accept: true }))}>موافق، أكّد الطلب</Button>
            <Button block variant="secondary" busy={busy === "no"} onClick={() => act("no", () => supabase().rpc("respond_to_request_offer", { p_request: r.id, p_pharmacy: offer.pharmacy_id, p_accept: false }))}>لا، دوّر على صيدلية تانية</Button>
          </Card>
        )}

        {r.status === "expired" && (
          <Empty title="مفيش صيدلية أكدت الطلب" body="جرّب تختار صيدلية بنفسك من صفحة المنتج، أو ابعت الطلب تاني بعد شوية." action={<Link href="/search" className="font-semibold text-brand">ابحث عن صيدلية</Link>} />
        )}
        {r.status === "cancelled" && <Empty title="تم إلغاء الطلب" />}
        {r.status === "confirmed" && <Loading />}

        {err && <ErrorBox>{err}</ErrorBox>}

        <Card className="flex flex-col gap-1 text-sm">
          <p className="font-bold">المنتجات</p>
          {items.map((i) => (
            <p key={i.id}>{i.quantity} × {i.product_snapshot.name_ar} <span className="text-xs text-muted">{productLabel(i.product_snapshot)}</span></p>
          ))}
          <p className="text-xs text-muted">{r.fulfillment === "delivery" ? "توصيل" : "استلام من الصيدلية"} · {PAYMENT_LABEL[r.payment_method]} · {dateTime(r.created_at)}</p>
        </Card>

        {(r.status === "open" || r.status === "offered") && (
          <Button block variant="danger" busy={busy === "cancel"} onClick={() => act("cancel", () => supabase().rpc("cancel_order_request", { p_request: r.id }))}>إلغاء الطلب</Button>
        )}
      </div>
    </main>
  );
}

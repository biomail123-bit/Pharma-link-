"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { PAYMENT_LABEL, dateTime, egp, errText, productLabel, timeAgo } from "@/lib/format";
import { PageHead } from "@/components/staff-shell";
import { Badge, Button, Card, Empty, ErrorBox, Loading, cx, inputCls } from "@/components/ui";

type Item = { id: string; quantity: number; product: Record<string, string | null>; my_price: number | null; my_available: boolean | null; my_discount: number | null };
type NearReq = {
  id: string; request_number: string; status: "open" | "offered"; fulfillment: "delivery" | "pickup"; payment_method: string;
  area_name: string; customer_note: string | null; created_at: string; expires_at: string; delivery_fee: number | null; eta_min: number | null;
  offer_total: number | null; items: Item[];
};
type Edit = Record<string, { on: boolean; price: string }>;

const suggested = (i: Item) => (i.my_price == null ? "" : String(i.my_discount ? Math.round(i.my_price * (100 - i.my_discount)) / 100 : i.my_price));

function RequestCard({ r, phId, onDone }: { r: NearReq; phId: string; onDone: (orderId?: string) => void }) {
  const [edit, setEdit] = useState<Edit>(() => Object.fromEntries(r.items.map((i) => [i.id, { on: i.my_price != null && i.my_available !== false, price: suggested(i) }])));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sub = r.items.reduce((s, i) => s + (edit[i.id].on ? Number(edit[i.id].price || 0) * i.quantity : 0), 0);
  const fee = r.fulfillment === "delivery" ? Number(r.delivery_fee ?? 0) : 0;

  const run = async (key: string, fn: () => PromiseLike<{ data: unknown; error: unknown }>) => {
    setBusy(key); setErr(null);
    const { data, error } = await fn();
    setBusy(null);
    if (error) { setErr(errText(error)); return; }
    onDone((data as { order_id?: string } | null)?.order_id);
  };
  const offer = () => {
    for (const i of r.items) if (edit[i.id].on && !(Number(edit[i.id].price) > 0)) return setErr(`اكتب سعر ${i.product.name_ar}`);
    if (!r.items.some((i) => edit[i.id].on)) return setErr("لو مفيش ولا منتج متوفر اختار «مش متوفر عندنا»");
    run("offer", () => supabase().rpc("offer_on_request", {
      p_request: r.id, p_pharmacy: phId,
      p_items: r.items.map((i) => ({ item_id: i.id, is_available: edit[i.id].on, unit_price: edit[i.id].on ? Number(edit[i.id].price) : null })),
    }));
  };

  return (
    <Card className={cx("flex flex-col gap-3", r.status === "offered" && "border-brand")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-bold">{r.request_number} · {r.area_name}</p>
          <p className="text-xs text-muted">{r.fulfillment === "delivery" ? `توصيل · رسومك ${fee ? egp(fee) : "مجاني"}` : "استلام من الصيدلية"} · {PAYMENT_LABEL[r.payment_method]} · {timeAgo(r.created_at)}</p>
        </div>
        {r.status === "offered" ? <Badge tone="ok">في انتظار موافقة العميل</Badge> : <Badge tone="warn">مفتوح لحد {dateTime(r.expires_at)}</Badge>}
      </div>

      {r.status === "offered" ? (
        <>
          <p className="text-sm">بعتّ للعميل إجمالي <b className="num">{egp(r.offer_total)}</b>. أول ما يوافق الطلب يظهر في «الطلبات» مقبول وجاهز للتجهيز، ببيانات العميل كاملة.</p>
          <Button variant="secondary" busy={busy === "withdraw"} onClick={() => run("withdraw", () => supabase().rpc("decline_request", { p_request: r.id, p_pharmacy: phId }))}>سحب العرض</Button>
        </>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-right text-xs text-muted"><th className="py-1">المنتج</th><th>الكمية</th><th>متوفر</th><th>سعر الوحدة</th></tr></thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.id} className="border-t border-line">
                    <td className="py-2"><b>{i.product.name_ar}</b><div className="text-xs text-muted">{productLabel(i.product)}{i.product.regulatory_class === "prescription" ? " · بروشتة" : ""}</div>{i.my_price == null && <div className="text-[11px] text-warn">مش مسجل في مخزونك</div>}</td>
                    <td className="num">{i.quantity}</td>
                    <td><input type="checkbox" aria-label={`متوفر ${i.product.name_ar}`} checked={edit[i.id].on} onChange={(e) => setEdit({ ...edit, [i.id]: { ...edit[i.id], on: e.target.checked } })} /></td>
                    <td><div className="w-28"><input aria-label={`سعر ${i.product.name_ar}`} inputMode="decimal" disabled={!edit[i.id].on} value={edit[i.id].price} onChange={(e) => setEdit({ ...edit, [i.id]: { ...edit[i.id], price: e.target.value.replace(/[^0-9.]/g, "") } })} className={inputCls + " py-1.5"} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.customer_note && <p className="rounded-lg bg-[#f3f6f5] p-2 text-sm">ملاحظة العميل: {r.customer_note}</p>}
          <p className="text-sm">الإجمالي اللي هيشوفه العميل: <b className="num">{egp(sub + fee)}</b></p>
          <p className="text-xs text-muted">أول صيدلية تأكد بتاخد الطلب. اسم العميل ورقمه وعنوانه بيظهروا بعد ما يوافق على عرضك.</p>
          <div className="flex flex-wrap gap-2">
            <Button busy={busy === "offer"} onClick={offer}>تأكيد التوفر والسعر</Button>
            <Button variant="secondary" busy={busy === "decline"} onClick={() => run("decline", () => supabase().rpc("decline_request", { p_request: r.id, p_pharmacy: phId }))}>مش متوفر عندنا</Button>
          </div>
        </>
      )}
      {err && <ErrorBox>{err}</ErrorBox>}
    </Card>
  );
}

export default function PharmacyNearbyRequests() {
  const { ph } = usePharmacy();
  const router = useRouter();
  const list = useLoad(async () => must(await supabase().rpc("pharmacy_nearby_requests", { p_pharmacy: ph.id })) as NearReq[], [ph.id]);

  useEffect(() => {
    const t = setInterval(() => list.reload(), 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ph.id]);

  return (
    <>
      <PageHead title="طلبات قريبة" sub="عملاء في منطقتك طلبوا من «أقرب صيدلية متاحة». أول صيدلية تأكد التوفر والسعر تاخد الطلب، والعميل يوافق عليها قبل التجهيز." />
      {list.error && <ErrorBox onRetry={list.reload}>{list.error}</ErrorBox>}
      {list.loading && !list.data && <Loading />}
      {list.data?.length === 0 && <Empty title="مفيش طلبات قريبة دلوقتي" body="أول ما عميل في منطقتك يبعت طلب هيظهر هنا مع تنبيه صوتي." />}
      <div className="flex flex-col gap-3">
        {list.data?.map((r) => (
          <RequestCard key={`${r.id}-${r.status}`} r={r} phId={ph.id} onDone={(orderId) => (orderId ? router.push(`/pharmacy/orders/${orderId}`) : list.reload())} />
        ))}
      </div>
    </>
  );
}

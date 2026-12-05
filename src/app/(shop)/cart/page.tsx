"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { cartSubtotal, clearCart, setQty, useCart } from "@/lib/cart";
import { egp, timeAgo } from "@/lib/format";
import { BackHeader, Badge, Button, Card, Empty, ErrorBox } from "@/components/ui";
import { CART_NOTE_KEY } from "@/components/reorder-button";

type Live = { product_id: string; price: number; is_available: boolean; last_updated_at: string };

export default function CartPage() {
  const cart = useCart();
  const router = useRouter();
  const [live, setLive] = useState<Record<string, Live> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    // one-time note left by "order again" (read after mount to keep server and client markup equal)
    try {
      const n = sessionStorage.getItem(CART_NOTE_KEY);
      sessionStorage.removeItem(CART_NOTE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (n) setNote(n);
    } catch {}
  }, []);
  const ids = cart.items.map((i) => i.productId).join(",");

  useEffect(() => {
    if (!cart.pharmacyId || !ids) return;
    supabase().rpc("get_pharmacy_offers", { p_pharmacy: cart.pharmacyId, p_products: ids.split(",") }).then(({ data, error }) => {
      if (error) return setErr("تعذر تحديث الأسعار الحالية");
      const map = Object.fromEntries((data as Live[]).map((r) => [r.product_id, r]));
      setLive(map);
    });
  }, [cart.pharmacyId, ids]);

  if (!cart.items.length) {
    return (
      <main>
        <BackHeader title="السلة" />
        <div className="p-4"><Empty title="السلة فارغة" body="ابحث عن منتج وأضفه من الصيدلية التي تناسبك." action={<Link href="/search" className="mt-2 font-semibold text-brand">ابدأ البحث</Link>} /></div>
      </main>
    );
  }
  const unavailable = cart.items.filter((i) => live && (!live[i.productId] || !live[i.productId].is_available));
  return (
    <main>
      <BackHeader title="السلة" action={<button onClick={clearCart} className="px-2 text-sm text-danger">تفريغ</button>} />
      <div className="flex flex-col gap-3 p-4">
        <Card className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted">الطلب من</p>
            <p className="font-bold">{cart.pharmacyName ?? "أقرب صيدلية متاحة"}</p>
          </div>
          {cart.replacesOrderId && <Badge tone="info">بديل لطلب سابق</Badge>}
        </Card>
        {note && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">{note}</p>}
        {err && <ErrorBox>{err}</ErrorBox>}
        {cart.items.map((i) => {
          const l = live?.[i.productId];
          return (
            <Card key={i.productId} className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{i.name}</p>
                  <p className="text-xs text-muted">{i.detail}</p>
                  {l && <p className="text-[11px] text-muted">آخر تحديث للمخزون {timeAgo(l.last_updated_at)}</p>}
                  {live && (!l || !l.is_available) && <Badge tone="danger">لم يعد متوفرًا في هذه الصيدلية</Badge>}
                </div>
                <p className="num font-bold">{i.price ? egp(i.price * i.qty) : "—"}</p>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted">{i.price ? `${cart.pharmacyId ? "" : "من "}${egp(i.price)} للوحدة` : "السعر تحدده الصيدلية"}</span>
                <div className="flex items-center gap-1" role="group" aria-label={`كمية ${i.name}`}>
                  <button onClick={() => setQty(i.productId, i.qty - 1)} aria-label="إنقاص" className="grid h-9 w-9 place-items-center rounded-lg border border-line text-lg">−</button>
                  <span className="num w-8 text-center font-semibold">{i.qty}</span>
                  <button onClick={() => setQty(i.productId, i.qty + 1)} aria-label="زيادة" className="grid h-9 w-9 place-items-center rounded-lg border border-line text-lg">+</button>
                </div>
              </div>
            </Card>
          );
        })}
        <Card className="flex items-center justify-between">
          <span>الإجمالي التقديري للمنتجات</span>
          <span className="num text-lg font-bold">{egp(cartSubtotal(cart))}</span>
        </Card>
        <p className="text-xs text-muted">السعر النهائي والتوفر تؤكدهما الصيدلية عند قبول الطلب. رسوم التوصيل تظهر في الخطوة التالية.</p>
        {cart.pharmacyId ? (
          <>
            {unavailable.length > 0 && <ErrorBox>احذف المنتجات غير المتوفرة أو اختر صيدلية أخرى قبل المتابعة.</ErrorBox>}
            <Button block disabled={unavailable.length > 0} onClick={() => router.push("/checkout")}>متابعة الطلب من {cart.pharmacyName}</Button>
            <Button block variant="secondary" onClick={() => router.push("/request")}>أو اطلبه من أقرب صيدلية متاحة</Button>
          </>
        ) : (
          <Button block onClick={() => router.push("/request")}>اطلب من أقرب صيدلية متاحة</Button>
        )}
      </div>
    </main>
  );
}

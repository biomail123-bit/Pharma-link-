"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { addToCart, addToCartAny, canAddFrom, cartStore, setQty, useCart, type CartItem } from "@/lib/cart";
import { cx } from "./ui";

type Item = Omit<CartItem, "qty">;

/**
 * "+" next to a product. Without a pharmacy (search results): adds to the current pharmacy's cart when that
 * pharmacy has it, otherwise to a cart sent to the nearest available pharmacy. With a pharmacy (an offer card):
 * adds from that pharmacy. Once in the cart it turns into − n +.
 */
export function QuickAdd({ item, pharmacy, productHref, onConflict, disabled }: { item: Item; pharmacy?: { id: string; name: string }; productHref: string; onConflict?: () => void; disabled?: boolean }) {
  const cart = useCart();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const inCart = cart.items.find((i) => i.productId === item.productId);
  const stop = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); };

  const add = async (e: React.MouseEvent) => {
    stop(e);
    if (pharmacy) {
      if (!canAddFrom(pharmacy.id)) return onConflict ? onConflict() : router.push(productHref); // cart holds another pharmacy
      return addToCart(pharmacy, item);
    }
    const c = cartStore.get();
    if (c.pharmacyId && c.items.length) {
      setBusy(true);
      const { data } = await supabase().rpc("get_pharmacy_offers", { p_pharmacy: c.pharmacyId, p_products: [item.productId] });
      setBusy(false);
      const row = (data as { price: number; is_available: boolean }[] | null)?.[0];
      if (row?.is_available) return addToCart({ id: c.pharmacyId, name: c.pharmacyName ?? "" }, { ...item, price: Number(row.price) });
    }
    addToCartAny(item);
  };

  const btn = "grid h-9 w-9 place-items-center rounded-full text-lg font-bold";
  if (inCart) {
    return (
      <div className="flex items-center gap-1" role="group" aria-label={`كمية ${item.name}`} onClick={stop}>
        <button onClick={(e) => { stop(e); setQty(item.productId, inCart.qty - 1); }} aria-label="إنقاص" className={cx(btn, "border border-line bg-white")}>−</button>
        <span className="num w-6 text-center font-semibold">{inCart.qty}</span>
        <button onClick={(e) => { stop(e); setQty(item.productId, inCart.qty + 1); }} aria-label="زيادة" className={cx(btn, "bg-brand text-white")}>+</button>
      </div>
    );
  }
  return (
    <button onClick={add} disabled={busy || disabled} aria-label={`أضف ${item.name} للسلة`} className={cx(btn, "bg-brand text-white disabled:opacity-50")}>+</button>
  );
}

"use client";
import { supabase } from "./supabase/client";
import { replaceCart } from "./cart";
import { productLabel } from "./format";

type Snap = Record<string, string | number | null>;

/**
 * "Order again": refill the cart with a past order's items at today's prices.
 * Same pharmacy when it is still active and has them; items it no longer has are left out (and reported).
 * If it has none of them, the cart goes to the nearest available pharmacy instead.
 */
export async function reorder(orderId: string): Promise<{ added: number; missing: string[]; nearest: boolean }> {
  const sb = supabase();
  const [{ data: o, error: e1 }, { data: items, error: e2 }] = await Promise.all([
    sb.from("orders").select("pharmacy_id, pharmacies(name_ar, status)").eq("id", orderId).single(),
    sb.from("order_items").select("product_id, quantity, product_snapshot").eq("order_id", orderId),
  ]);
  if (e1 || e2 || !o || !items?.length) throw new Error("تعذر تحميل الطلب");
  const list = items as { product_id: string; quantity: number; product_snapshot: Snap }[];
  const ph = (o as unknown as { pharmacy_id: string; pharmacies: { name_ar: string; status: string } | null });
  const toItem = (i: (typeof list)[number], price: number) => ({
    productId: i.product_id, name: String(i.product_snapshot.name_ar), detail: productLabel(i.product_snapshot as never),
    price, qty: i.quantity, regulatoryClass: String(i.product_snapshot.regulatory_class ?? ""),
  });

  const { data: live } = await sb.rpc("get_pharmacy_offers", { p_pharmacy: ph.pharmacy_id, p_products: list.map((i) => i.product_id) });
  const map = new Map(((live ?? []) as { product_id: string; price: number; is_available: boolean }[]).map((r) => [r.product_id, r]));
  const avail = list.filter((i) => map.get(i.product_id)?.is_available);
  if (avail.length && ph.pharmacies) {
    replaceCart({ pharmacyId: ph.pharmacy_id, pharmacyName: ph.pharmacies.name_ar, items: avail.map((i) => toItem(i, Number(map.get(i.product_id)!.price))) });
    return { added: avail.length, missing: list.filter((i) => !avail.includes(i)).map((i) => String(i.product_snapshot.name_ar)), nearest: false };
  }
  replaceCart({ pharmacyId: null, pharmacyName: null, items: list.map((i) => toItem(i, 0)) });
  return { added: list.length, missing: [], nearest: true };
}

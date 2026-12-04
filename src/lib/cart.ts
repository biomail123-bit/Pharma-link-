"use client";
import { createLocalStore } from "./store";

export type CartItem = {
  productId: string;
  name: string;
  detail: string;
  price: number; // price seen at add time (estimate, re-checked at checkout)
  qty: number;
  regulatoryClass?: string | null;
};
export type Cart = {
  pharmacyId: string | null;
  pharmacyName: string | null;
  items: CartItem[];
  replacesOrderId?: string | null;
};

const EMPTY: Cart = { pharmacyId: null, pharmacyName: null, items: [], replacesOrderId: null };
export const cartStore = createLocalStore<Cart>("pl.cart.v1", EMPTY);
export const useCart = cartStore.use;

/** One order = one pharmacy. Returns false if the cart holds another pharmacy's items. */
export function canAddFrom(pharmacyId: string) {
  const c = cartStore.get();
  return !c.pharmacyId || c.pharmacyId === pharmacyId || c.items.length === 0;
}

export function addToCart(pharmacy: { id: string; name: string }, item: Omit<CartItem, "qty">, qty = 1) {
  cartStore.set((c) => {
    const base: Cart = c.pharmacyId === pharmacy.id ? c : { ...EMPTY, pharmacyId: pharmacy.id, pharmacyName: pharmacy.name };
    const existing = base.items.find((i) => i.productId === item.productId);
    const items = existing
      ? base.items.map((i) => (i.productId === item.productId ? { ...i, price: item.price, qty: Math.min(100, i.qty + qty) } : i))
      : [...base.items, { ...item, qty }];
    return { ...base, items };
  });
}

/** Add to a cart sent to the nearest available pharmacy (no pharmacy chosen). Keeps existing items. */
export function addToCartAny(item: Omit<CartItem, "qty">, qty = 1) {
  cartStore.set((c) => {
    const existing = c.items.find((i) => i.productId === item.productId);
    const items = existing
      ? c.items.map((i) => (i.productId === item.productId ? { ...i, qty: Math.min(100, i.qty + qty) } : i))
      : [...c.items, { ...item, qty }];
    return { pharmacyId: null, pharmacyName: null, items, replacesOrderId: null };
  });
}

export function setQty(productId: string, qty: number) {
  cartStore.set((c) => {
    const items = qty <= 0 ? c.items.filter((i) => i.productId !== productId) : c.items.map((i) => (i.productId === productId ? { ...i, qty: Math.min(100, qty) } : i));
    return items.length ? { ...c, items } : EMPTY;
  });
}

export function clearCart() {
  cartStore.set(EMPTY);
}

export function replaceCart(c: Cart) {
  cartStore.set(c);
}

export const cartCount = (c: Cart) => c.items.reduce((s, i) => s + i.qty, 0);
export const cartSubtotal = (c: Cart) => c.items.reduce((s, i) => s + i.qty * i.price, 0);

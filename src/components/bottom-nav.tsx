"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart, cartCount } from "@/lib/cart";
import { cx } from "./ui";

const I = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  offers: <><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  orders: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
};
const TABS = [
  { href: "/", label: "الرئيسية", icon: I.home },
  { href: "/search", label: "البحث", icon: I.search },
  { href: "/offers", label: "العروض", icon: I.offers },
  { href: "/orders", label: "طلباتي", icon: I.orders },
  { href: "/account", label: "حسابي", icon: I.account },
];

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="التنقل الرئيسي" className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(8px,env(safe-area-inset-bottom))]">
      <ul className="mx-auto grid max-w-lg grid-cols-5 rounded-[26px] border border-white/70 bg-white/90 px-1 py-1 shadow-[0_10px_30px_rgb(16_40_36/0.12)] backdrop-blur">
        {TABS.map((t) => {
          const on = t.href === "/" ? path === "/" : path.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={on ? "page" : undefined} className={cx("flex flex-col items-center gap-0.5 py-1.5 text-[11px]", on ? "text-brand font-semibold" : "text-muted")}>
                <span className={cx("grid h-8 w-12 place-items-center rounded-full", on && "bg-brand-soft")}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={on ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">{t.icon}</svg></span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function CartFab() {
  const cart = useCart();
  const n = cartCount(cart);
  const path = usePathname();
  if (!n || path.startsWith("/cart") || path.startsWith("/checkout")) return null;
  return (
    <Link href="/cart" className="above-nav fixed left-1/2 z-30 flex max-w-[calc(100%-32px)] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-brand px-5 py-3 text-sm font-semibold text-white shadow-lg">
      <span>السلة</span>
      <span className="grid h-6 min-w-6 place-items-center rounded-full bg-white px-1.5 text-brand">{n}</span>
      <span className="truncate opacity-80">· {cart.pharmacyName ?? "أقرب صيدلية متاحة"}</span>
    </Link>
  );
}

"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { supabase } from "@/lib/supabase/client";
import { DemoBanner, cx } from "./ui";
import { BrandMark } from "./brand";

export type NavItem = { href: string; label: string; badge?: number | null; exact?: boolean };

/** Desktop sidebar + mobile top tabs, shared by the pharmacy and admin dashboards. */
export function StaffShell({ title, subtitle, nav, children, top, loginPath }: { title: string; subtitle?: ReactNode; nav: NavItem[]; children: ReactNode; top?: ReactNode; loginPath: string }) {
  const path = usePathname();
  const router = useRouter();
  const on = (n: NavItem) => (n.exact ? path === n.href : path === n.href || path.startsWith(n.href + "/"));
  const signOut = async () => {
    await supabase().auth.signOut();
    router.replace(loginPath);
  };
  return (
    <div className="min-h-screen bg-[#f4f6f5]">
      <DemoBanner />
      <div className="flex flex-col md:flex-row">
        <aside className="bg-[#10201d] text-[#d8e6e2] md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto">
          <div className="flex items-center justify-between px-4 py-4 md:block">
            <div>
              <p className="flex items-center gap-2 text-[17px] font-bold text-white"><BrandMark size={24} tile /> فارما لينك</p>
              <div className="text-[13px]">{subtitle}</div>
            </div>
            <button onClick={signOut} className="text-xs underline md:hidden">خروج</button>
          </div>
          <nav aria-label="القائمة" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} aria-current={on(n) ? "page" : undefined} className={cx("flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm", on(n) ? "bg-[#134a41] text-white" : "hover:bg-white/5")}>
                <span>{n.label}</span>
                {!!n.badge && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#f5b93c] px-1 text-[11px] font-bold text-[#10201d]">{n.badge}</span>}
              </Link>
            ))}
            <button onClick={signOut} className="hidden rounded-xl px-3 py-2.5 text-right text-sm hover:bg-white/5 md:block">تسجيل الخروج</button>
          </nav>
        </aside>
        <div className="min-w-0 flex-1">
          {top}
          <main className="mx-auto flex max-w-6xl flex-col gap-5 p-4 md:p-6">
            <h1 className="sr-only">{title}</h1>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

export function PageHead({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-[22px] font-bold">{title}</h2>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "warn" | "danger" | "ok" }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-line bg-white p-3.5">
      <span className="text-xs text-muted">{label}</span>
      <span className={cx("num text-2xl font-bold", tone === "warn" && "text-warn", tone === "danger" && "text-danger", tone === "ok" && "text-ok")}>{value}</span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </div>
  );
}

export function Table({ head, children, minWidth = 720 }: { head: ReactNode[]; children: ReactNode; minWidth?: number }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white">
      <table className="w-full border-collapse text-sm" style={{ minWidth }}>
        <thead>
          <tr className="bg-[#f3f6f5] text-right text-[#3c4a47]">{head.map((h, i) => <th key={i} className="px-3.5 py-2.5 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-[#eef1f0] [&_td]:px-3.5 [&_td]:py-2.5">{children}</tbody>
      </table>
    </div>
  );
}

export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} aria-pressed={value === k} className={cx("rounded-full border px-3.5 py-1.5 text-[13px]", value === k ? "border-brand bg-brand text-white" : "border-[#cfd9d5] bg-white")}>{l}</button>
      ))}
    </div>
  );
}

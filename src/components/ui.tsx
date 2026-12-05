"use client";
import Link from "next/link";
import type { ReactNode, ButtonHTMLAttributes, CSSProperties } from "react";
import { IS_DEMO } from "@/lib/format";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Tone = "info" | "ok" | "warn" | "danger" | "neutral" | "brand";
const TONES: Record<Tone, string> = {
  info: "bg-brand-soft text-brand",
  brand: "bg-brand text-white",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-[#eef1f0] text-[#3c4a47]",
};
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONES[tone], className)}>{children}</span>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; busy?: boolean; block?: boolean };
export function Button({ variant = "primary", busy, block, className, children, disabled, ...rest }: BtnProps) {
  const v = {
    primary: "bg-brand text-white hover:bg-brand-dark",
    secondary: "border border-brand text-brand bg-white hover:bg-brand-soft",
    danger: "border border-danger text-danger bg-white hover:bg-danger-soft",
    ghost: "text-brand hover:bg-brand-soft",
  }[variant];
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={cx("inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[15px] font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed", v, block && "w-full", className)}
    >
      {busy && <Spinner small />}
      {children}
    </button>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return <span aria-hidden className={cx("inline-block animate-spin rounded-full border-2 border-current border-t-transparent", small ? "h-4 w-4" : "h-6 w-6")} />;
}

export function Loading({ label = "جارٍ التحميل…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-12 text-muted">
      <Spinner /> <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-3 text-sm text-danger flex items-center justify-between gap-3">
      <span>{children}</span>
      {onRetry && <button onClick={onRetry} className="font-semibold underline">إعادة المحاولة</button>}
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-white px-6 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {body && <p className="text-sm text-muted">{body}</p>}
      {action}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("soft p-4", className)}>{children}</div>;
}

/** Colorful emoji in a soft glossy tile. */
export function IconTile({ emoji, tint, small }: { emoji: string; tint?: string; small?: boolean }) {
  return <span aria-hidden className={cx("icon-tile", small && "sm")} style={tint ? ({ "--tile": tint } as CSSProperties) : undefined}><span>{emoji}</span></span>;
}

export function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id?: string }) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}
export const inputCls = "w-full rounded-xl border border-[#cfd9d5] bg-white px-3 py-2.5 text-[15px] outline-none focus:border-brand";

export function DemoBanner() {
  if (!IS_DEMO) return null;
  return <div className="bg-[#fff4d6] px-4 py-1.5 text-center text-xs text-[#6b4e00]">وضع تجريبي: الصيدليات والأسعار المعروضة بيانات تجريبية</div>;
}

export function BackHeader({ title, href, action }: { title: string; href?: string; action?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-white/95 px-3 py-2.5 backdrop-blur">
      {href ? (
        <Link href={href} aria-label="رجوع" className="grid h-10 w-10 place-items-center rounded-full hover:bg-ground">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
        </Link>
      ) : (
        <button onClick={() => history.back()} aria-label="رجوع" className="grid h-10 w-10 place-items-center rounded-full hover:bg-ground">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      )}
      <h1 className="flex-1 truncate text-[17px] font-bold">{title}</h1>
      {action}
    </header>
  );
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex text-[#e6a700]" aria-label={`التقييم ${value.toFixed(1)} من 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24" fill={i <= Math.round(value) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5">
          <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
        </svg>
      ))}
    </span>
  );
}

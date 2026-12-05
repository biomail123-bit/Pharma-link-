"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { reorder } from "@/lib/reorder";
import { Button } from "./ui";

export const CART_NOTE_KEY = "pl.cartNote";

export function ReorderButton({ orderId, compact, label = "اطلب نفس الطلب تاني" }: { orderId: string; compact?: boolean; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    setBusy(true); setErr(null);
    try {
      const r = await reorder(orderId);
      const note = r.nearest
        ? "الصيدلية دي مبقاش عندها الأصناف دي، فالطلب هيروح لأقرب صيدلية متاحة."
        : r.missing.length ? `مش متوفر دلوقتي عند نفس الصيدلية: ${r.missing.join("، ")}` : "";
      try { if (note) sessionStorage.setItem(CART_NOTE_KEY, note); } catch {}
      router.push("/cart");
    } catch (x) {
      setErr((x as Error).message);
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex flex-col gap-1">
      <Button variant={compact ? "secondary" : "primary"} busy={busy} onClick={go} className={compact ? "px-3 py-1.5 text-sm" : ""} block={!compact}>🔁 {label}</Button>
      {err && <span className="text-xs text-danger">{err}</span>}
    </span>
  );
}

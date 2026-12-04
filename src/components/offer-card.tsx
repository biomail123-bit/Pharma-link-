"use client";
import Link from "next/link";
import { egp } from "@/lib/format";
import { Badge } from "./ui";
import { QuickAdd } from "./quick-add";

export type Offer = {
  id: string; type: string; title_ar: string; body_ar: string | null; offer_text: string | null; discount_percent: number | null;
  is_sponsored: boolean; ends_at: string; pharmacy_id: string; pharmacy_name: string; product_id: string | null; product_name: string | null;
  strength: string | null; pack_size: string | null; price: number | null; offer_price: number | null;
};

export function OfferCard({ o }: { o: Offer }) {
  const body = (
    <div className="flex h-full flex-col gap-2 rounded-2xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        {o.discount_percent ? <Badge tone="brand">خصم {Number(o.discount_percent)}%</Badge> : <Badge tone="info">عرض</Badge>}
        {o.is_sponsored && <Badge>إعلان ممول</Badge>}
      </div>
      <p className="font-bold leading-snug">{o.title_ar}</p>
      {o.product_name && <p className="text-sm text-muted">{[o.product_name, o.strength, o.pack_size].filter(Boolean).join(" · ")}</p>}
      {o.offer_text && <p className="text-sm">{o.offer_text}</p>}
      {o.price != null && (
        <p className="num">
          {o.offer_price != null && Number(o.offer_price) < Number(o.price) ? (
            <>
              <span className="font-bold text-brand">{egp(o.offer_price)}</span> <s className="text-xs text-muted">{egp(o.price)}</s>
            </>
          ) : (
            <span className="font-bold text-brand">{egp(o.price)}</span>
          )}
        </p>
      )}
      <div className="mt-auto flex items-end justify-between gap-2">
        <p className="text-xs text-muted">{o.pharmacy_name} · ينتهي {new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long", timeZone: "Africa/Cairo" }).format(new Date(o.ends_at))}</p>
        {o.product_id && o.price != null && (
          <QuickAdd productHref={`/product/${o.product_id}`} pharmacy={{ id: o.pharmacy_id, name: o.pharmacy_name }}
            item={{ productId: o.product_id, name: o.product_name ?? o.title_ar, detail: [o.strength, o.pack_size].filter(Boolean).join(" · "), price: Number(o.offer_price ?? o.price) }} />
        )}
      </div>
    </div>
  );
  return o.product_id ? <Link href={`/product/${o.product_id}`}>{body}</Link> : body;
}

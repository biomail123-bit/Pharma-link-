"use client";
import Link from "next/link";
import { egp, isOpenNow } from "@/lib/format";
import { deliveryTo, type PublicPharmacy } from "@/lib/pharmacies";
import { FavoriteButton } from "./favorite-button";
import { Badge, IconTile } from "./ui";

export function PharmacyCard({ p, areaId, compact }: { p: PublicPharmacy; areaId?: number | null; compact?: boolean }) {
  const open = isOpenNow(p.working_hours, p.is_24h);
  const d = deliveryTo(p, areaId);
  return (
    <Link href={`/pharmacies/${p.id}`} className="soft relative flex h-full flex-col gap-2 p-3 active:scale-[0.99]">
      <div className="flex items-start gap-3">
        {p.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-2xl border border-line bg-white object-contain" />
        ) : (
          <IconTile emoji="🏥" tint="#e6f6f1" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{p.name_ar}</p>
          <p className="truncate text-xs text-muted">{p.areas?.name_ar}{!compact && ` · ${p.address_line}`}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {open === true && <Badge tone="ok">مفتوح الآن</Badge>}
            {open === false && <Badge tone="danger">مغلق الآن</Badge>}
            {p.is_24h && <Badge tone="info">24 ساعة</Badge>}
            {p.is_demo && <Badge>تجريبي</Badge>}
          </div>
        </div>
        <FavoriteButton pharmacyId={p.id} name={p.name_ar} className="shrink-0" />
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs font-medium">
        {Number(p.rating_count) > 0 && <span className="rounded-full bg-[#fff8e1] px-2.5 py-1">⭐ {Number(p.rating_avg).toFixed(1)} ({p.rating_count})</span>}
        {d ? (
          <>
            <span className="rounded-full bg-[#eef6f4] px-2.5 py-1">🛵 {d.eta} دقيقة</span>
            {!compact && <span className="rounded-full bg-[#eef6f4] px-2.5 py-1">💵 توصيل {d.fee ? egp(d.fee) : "مجاني"}</span>}
          </>
        ) : (
          areaId != null && <span className="rounded-full bg-[#f1f3f2] px-2.5 py-1">🚫 لا يوصل لمنطقتك</span>
        )}
        {p.pickup_enabled && <span className="rounded-full bg-[#eaf0ff] px-2.5 py-1">🏪 استلام</span>}
      </div>
    </Link>
  );
}

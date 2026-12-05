"use client";
import Link from "next/link";
import { egp, productLabel, REG_CLASS_LABEL } from "@/lib/format";
import { Badge, IconTile } from "./ui";
import { QuickAdd } from "./quick-add";

export type ProductHit = {
  id: string; name_ar: string; name_en: string | null; brand: string | null; strength: string | null; dosage_form: string | null;
  pack_size: string | null; image_url: string | null; regulatory_class: string; offers_count: number; min_price: number | null;
};

const CLASS_EMOJI: Record<string, [string, string]> = {
  prescription: ["💊", "#fde7e4"], otc: ["💊", "#e3f1fb"], supplement: ["🍊", "#fff0d9"], cosmetic: ["🧴", "#fbe7f1"],
  medical_device: ["🩺", "#e6eefc"], controlled: ["💊", "#fde7e4"], other: ["🛍️", "#eaf5ef"],
};

export function ProductThumb({ url, regulatoryClass }: { url?: string | null; name: string; regulatoryClass?: string | null }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="h-14 w-14 shrink-0 rounded-2xl border border-line object-contain bg-white" />;
  }
  const [e, tint] = CLASS_EMOJI[regulatoryClass ?? ""] ?? ["💊", "#e7f2ef"];
  return <IconTile emoji={e} tint={tint} />;
}

export function ProductRow({ p }: { p: ProductHit }) {
  return (
    <Link href={`/product/${p.id}`} className="soft flex items-center gap-3 p-3">
      <ProductThumb url={p.image_url} name={p.name_ar} regulatoryClass={p.regulatory_class} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{p.name_ar}</p>
        <p className="truncate text-xs text-muted">{productLabel(p) || p.name_en}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {p.regulatory_class === "prescription" && <Badge tone="warn">{REG_CLASS_LABEL.prescription}</Badge>}
          {Number(p.offers_count) > 0 ? <Badge tone="info">متوفر في {p.offers_count} صيدلية</Badge> : <Badge>غير متوفر حاليًا</Badge>}
        </div>
      </div>
      {p.min_price != null && Number(p.offers_count) > 0 && (
        <div className="text-left">
          <p className="text-[11px] text-muted">يبدأ من</p>
          <p className="num font-bold text-brand">{egp(p.min_price)}</p>
        </div>
      )}
      {Number(p.offers_count) > 0 && (
        <QuickAdd productHref={`/product/${p.id}`} item={{ productId: p.id, name: p.name_ar, detail: productLabel(p), price: Number(p.min_price ?? 0), regulatoryClass: p.regulatory_class }} />
      )}
    </Link>
  );
}

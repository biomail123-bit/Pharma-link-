"use client";
import Link from "next/link";
import { egp, productLabel, REG_CLASS_LABEL } from "@/lib/format";
import { Badge, IconTile, Stars } from "./ui";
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

export type CardExtras = { best_price: number | null; list_price: number | null; discount_percent: number | null; is_sponsored: boolean; rating_avg: number | null; rating_count: number };

const UNITS: [RegExp, string][] = [
  [/(قرص|اقراص|أقراص|tab)/i, "قرص"], [/(كبسول|cap)/i, "كبسولة"], [/(كيس|sachet)/i, "كيس"], [/(امبول|أمبول|amp)/i, "أمبول"],
  [/(لبوس|supp)/i, "لبوسة"], [/(قطعة|قطع)/i, "قطعة"], [/(شريط|strip)/i, "شريط"], [/(حقن|vial)/i, "حقنة"],
];
/** "20 قرص" → 20 pieces, so the card can show the price per piece. Ignores ml / g sizes. */
export function unitsIn(...texts: (string | null | undefined)[]) {
  for (const t of texts) {
    if (!t) continue;
    const s = t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    for (const [re, label] of UNITS) {
      const m = s.match(new RegExp(`(\\d+)\\s*${re.source}`, "i"));
      if (m && Number(m[1]) > 1 && Number(m[1]) <= 1000) return { n: Number(m[1]), label };
    }
  }
  return null;
}

/** Grid card for search results: discount badge on the image, big price, old price, price per piece, stars, Rx mark. */
export function ProductCard({ p, x }: { p: ProductHit; x?: CardExtras }) {
  const rx = p.regulatory_class === "prescription" || p.regulatory_class === "controlled";
  const available = Number(p.offers_count) > 0;
  const price = x?.best_price != null ? Number(x.best_price) : p.min_price != null ? Number(p.min_price) : null;
  const disc = !rx && x?.discount_percent ? Math.round(Number(x.discount_percent)) : null;
  const units = unitsIn(p.pack_size, p.name_ar, p.name_en);
  const [e, tint] = CLASS_EMOJI[p.regulatory_class] ?? ["💊", "#e7f2ef"];
  return (
    <Link href={`/product/${p.id}`} className={"soft relative flex flex-col overflow-hidden" + (available ? "" : " opacity-75")}>
      <div className="relative grid h-32 place-items-center" style={{ background: `linear-gradient(160deg, ${tint}, #ffffff)` }}>
        {p.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image_url} alt="" className="h-24 w-24 object-contain" />
        ) : <span aria-hidden className="text-5xl drop-shadow-sm">{e}</span>}
        {disc && (
          <span className="absolute left-2 top-2 grid h-14 w-14 place-items-center rounded-full bg-[#ffd84d] text-[15px] font-bold text-[#3a2a00] shadow-sm" aria-label={`خصم ${disc}%`}>
            <span className="num" dir="ltr">-{disc}%</span>
          </span>
        )}
        {rx && <span className="absolute right-2 top-2 rounded-lg bg-white/95 px-2 py-0.5 text-xs font-bold text-danger shadow-sm" title="يحتاج روشتة">℞ روشتة</span>}
        {disc && x?.is_sponsored && <span className="absolute bottom-1.5 left-2 rounded bg-white/90 px-1.5 text-[10px] text-muted">إعلان ممول</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 min-h-[2.6em] text-[14px] font-semibold leading-snug">{p.name_ar}{p.strength && !p.name_ar.includes(p.strength) ? ` ${p.strength}` : ""}</p>
        {x && x.rating_count > 0 && x.rating_avg != null && (
          <p className="flex items-center gap-1 text-xs text-muted"><Stars value={Number(x.rating_avg)} size={12} /> <span className="num">({x.rating_count})</span></p>
        )}
        <p className="truncate text-xs text-muted">{[p.pack_size, p.dosage_form].filter(Boolean).join(" | ") || productLabel(p) || " "}</p>
        <div className="mt-auto flex items-end justify-between gap-1 pt-1">
          <div className="min-w-0">
            {available && price != null ? (
              <>
                <p className="text-[10px] text-muted">أقل سعر</p>
                <p className={"num text-xl font-bold leading-none " + (disc ? "text-[#d32f2f]" : "text-brand")}>{egp(price)}</p>
                {disc && x?.list_price != null && <p className="num text-[11px] text-muted">بدل <s>{egp(x.list_price)}</s></p>}
                {units && <p className="num text-[11px] text-muted">{egp(price / units.n)} / {units.label}</p>}
              </>
            ) : <Badge>غير متوفر حاليًا</Badge>}
          </div>
          {available && (
            <QuickAdd productHref={`/product/${p.id}`} item={{ productId: p.id, name: p.name_ar, detail: productLabel(p), price: price ?? 0, regulatoryClass: p.regulatory_class }} />
          )}
        </div>
        {available && <p className="text-[11px] font-medium text-brand">🏥 متوفر في {p.offers_count} صيدلية</p>}
      </div>
    </Link>
  );
}

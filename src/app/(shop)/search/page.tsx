"use client";
import { Suspense, useCallback, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useArea } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { AreaPicker } from "@/components/area-picker";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { ProductCard, type CardExtras, type ProductHit } from "@/components/product-row";
import { Empty, ErrorBox, Loading, cx } from "@/components/ui";

const PAGE = 30;

function SearchInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const area = useArea();
  const q = sp.get("q") ?? "";
  const cat = sp.get("cat") ? Number(sp.get("cat")) : null;
  const [text, setText] = useState(q);
  const [scan, setScan] = useState(false);
  const [page, setPage] = useState(1);

  const cats = useLoad(async () => must(await supabase().from("categories").select("id, name_ar").eq("is_active", true).is("parent_id", null).order("sort")) as { id: number; name_ar: string }[], []);
  const res = useLoad(async () => {
    if (!q && !cat) return [] as ProductHit[];
    return must(await supabase().rpc("search_products", { p_query: q || null, p_category: cat, p_area: area?.id ?? null, p_limit: PAGE * page, p_offset: 0 })) as ProductHit[];
  }, [q, cat, area?.id, page]);

  const ids = (res.data ?? []).map((p) => p.id);
  const extras = useLoad(async () => {
    if (!ids.length) return {} as Record<string, CardExtras>;
    const rows = must(await supabase().rpc("product_card_extras", { p_products: ids, p_area: area?.id ?? null })) as (CardExtras & { product_id: string })[];
    return Object.fromEntries(rows.map((r) => [r.product_id, r]));
  }, [ids.join(","), area?.id]);

  const go = (nq: string, ncat: number | null) => {
    const p = new URLSearchParams();
    if (nq.trim()) p.set("q", nq.trim());
    if (ncat) p.set("cat", String(ncat));
    router.replace(`/search?${p}`);
  };
  const onCode = useCallback((code: string) => {
    setScan(false);
    go(code, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main>
      <header className="sticky top-0 z-20 flex flex-col gap-3 border-b border-line bg-white px-4 py-3">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold">البحث</h1>
          <span className="text-brand"><AreaPicker compact /></span>
        </div>
        <form role="search" onSubmit={(e) => { e.preventDefault(); go(text, cat); }} className="flex gap-2">
          <label htmlFor="q" className="sr-only">ابحث</label>
          <input id="q" autoFocus={!q && !cat} value={text} onChange={(e) => setText(e.target.value)} placeholder="اسم الدواء، المادة الفعالة، الماركة أو الباركود" className="min-w-0 flex-1 rounded-xl border border-[#cfd9d5] px-3 py-2.5 outline-none focus:border-brand" />
          <button type="button" onClick={() => setScan(true)} aria-label="مسح الباركود بالكاميرا" className="grid w-12 place-items-center rounded-xl border border-[#cfd9d5]">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 8v8M11 8v8M14 8v8M17 8v8" /></svg>
          </button>
        </form>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
          <button onClick={() => go(text, null)} className={cx("shrink-0 rounded-full border px-3 py-1.5 text-sm", !cat ? "border-brand bg-brand text-white" : "border-[#cfd9d5] bg-white")}>الكل</button>
          {cats.data?.map((c) => (
            <button key={c.id} onClick={() => go(text, c.id)} className={cx("shrink-0 rounded-full border px-3 py-1.5 text-sm", cat === c.id ? "border-brand bg-brand text-white" : "border-[#cfd9d5] bg-white")}>{c.name_ar}</button>
          ))}
        </div>
      </header>
      <div className="flex flex-col gap-2 p-4">
        {!q && !cat && <Empty title="ابحث عن أي دواء أو منتج" body="بالاسم العربي أو الإنجليزي، المادة الفعالة، أو امسح الباركود." />}
        {res.error && <ErrorBox onRetry={res.reload}>{res.error}</ErrorBox>}
        {res.loading && !res.data?.length && <Loading />}
        {!res.loading && (q || cat) && res.data?.length === 0 && (
          <Empty title="لا توجد نتائج" body={area ? "جرّب كلمة أخرى أو غيّر المنطقة." : "جرّب كلمة أخرى."} />
        )}
        {!!res.data?.length && (
          <div className="grid grid-cols-2 gap-3">
            {res.data.map((p) => <ProductCard key={p.id} p={p} x={extras.data?.[p.id]} />)}
          </div>
        )}
        {res.data && res.data.length >= PAGE * page && (
          <button onClick={() => setPage(page + 1)} className="py-3 text-sm font-semibold text-brand">عرض المزيد</button>
        )}
      </div>
      {scan && <BarcodeScanner onCode={onCode} onClose={() => setScan(false)} />}
    </main>
  );
}

function Keyed() {
  const sp = useSearchParams();
  // remount on a new query so the input text and paging reset
  return <SearchInner key={`${sp.get("q") ?? ""}|${sp.get("cat") ?? ""}`} />;
}

export default function SearchPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Keyed />
    </Suspense>
  );
}

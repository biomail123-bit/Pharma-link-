"use client";
import { supabase } from "@/lib/supabase/client";
import { useArea } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { AreaPicker } from "@/components/area-picker";
import { Empty, ErrorBox, Loading } from "@/components/ui";
import { OfferCard, type Offer } from "@/components/offer-card";

export default function OffersPage() {
  const area = useArea();
  const offers = useLoad(async () => must(await supabase().rpc("get_offers", { p_area: area?.id ?? null })) as Offer[], [area?.id]);
  return (
    <main>
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-white px-4 py-3">
        <h1 className="text-lg font-bold">العروض</h1>
        <span className="text-brand"><AreaPicker compact /></span>
      </header>
      <div className="flex flex-col gap-3 p-4">
        <p className="text-xs text-muted">عروض تقدمها الصيدليات وتراجعها الإدارة. العروض لا تشمل الأدوية التي تحتاج روشتة. الإعلانات الممولة موضح عليها ذلك ولا تؤثر على ترتيب نتائج البحث.</p>
        {offers.loading && <Loading />}
        {offers.error && <ErrorBox onRetry={offers.reload}>{offers.error}</ErrorBox>}
        {offers.data?.length === 0 && <Empty title="لا توجد عروض حاليًا" body="جرّب منطقة أخرى أو ارجع لاحقًا." />}
        {offers.data?.map((o) => <OfferCard key={o.id} o={o} />)}
      </div>
    </main>
  );
}

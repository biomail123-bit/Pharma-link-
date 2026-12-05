"use client";
import { useState } from "react";
import { useArea } from "@/lib/area";
import { useAuth } from "@/lib/auth";
import { useLoad } from "@/lib/data";
import { useFavoriteIds } from "@/lib/favorites";
import { deliveryTo, loadPharmacies } from "@/lib/pharmacies";
import { AreaPicker } from "@/components/area-picker";
import { PharmacyCard } from "@/components/pharmacy-card";
import { BackHeader, Empty, ErrorBox, Loading, cx } from "@/components/ui";

export default function PharmaciesPage() {
  const area = useArea();
  const { user } = useAuth();
  const fav = useFavoriteIds(user?.id);
  const [all, setAll] = useState(false);
  const list = useLoad(() => loadPharmacies(), []);

  const rows = list.data ?? [];
  const near = rows.filter((p) => !area || p.area_id === area.id || deliveryTo(p, area.id));
  const shown = all || !area ? rows : near;
  const favs = rows.filter((p) => fav.ids.has(p.id));
  const others = shown.filter((p) => !fav.ids.has(p.id));

  return (
    <main>
      <BackHeader title="الصيدليات" href="/" action={<AreaPicker compact />} />
      <div className="flex flex-col gap-5 p-4">
        {list.error && <ErrorBox onRetry={list.reload}>{list.error}</ErrorBox>}
        {list.loading && !list.data && <Loading />}

        {favs.length > 0 && (
          <section aria-labelledby="fav-h" className="flex flex-col gap-2">
            <h2 id="fav-h" className="font-bold">صيدلياتي المفضلة ❤️</h2>
            {favs.map((p) => <PharmacyCard key={p.id} p={p} areaId={area?.id} />)}
          </section>
        )}

        {list.data && (
          <section aria-labelledby="near-h" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 id="near-h" className="font-bold">{area && !all ? `صيدليات ${area.name} وحواليها 🏥` : "كل الصيدليات 🏥"}</h2>
              {area && (
                <div role="group" aria-label="عرض" className="flex rounded-full bg-[#eef3f1] p-0.5 text-xs font-semibold">
                  <button onClick={() => setAll(false)} aria-pressed={!all} className={cx("rounded-full px-3 py-1", !all && "bg-white shadow-sm")}>منطقتي</button>
                  <button onClick={() => setAll(true)} aria-pressed={all} className={cx("rounded-full px-3 py-1", all && "bg-white shadow-sm")}>الكل</button>
                </div>
              )}
            </div>
            {others.length === 0 && (
              <Empty title={favs.length ? "مفيش صيدليات تانية هنا" : "مفيش صيدليات في منطقتك لسه"} body={area && !all ? "جرّب «الكل» أو غيّر المنطقة." : undefined} />
            )}
            {others.map((p) => <PharmacyCard key={p.id} p={p} areaId={area?.id} />)}
            {!user && <p className="text-xs text-muted">سجّل الدخول عشان تحفظ صيدلياتك المفضلة بعلامة 🤍.</p>}
          </section>
        )}
      </div>
    </main>
  );
}

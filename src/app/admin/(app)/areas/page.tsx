"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useLoad, must } from "@/lib/data";
import { useAdmin } from "@/lib/admin";
import { errText } from "@/lib/format";
import { PageHead, Table } from "@/components/staff-shell";
import { Badge, Button, Card, ErrorBox, Field, Loading, inputCls } from "@/components/ui";

type Gov = { id: number; name_ar: string };
type City = { id: number; governorate_id: number; name_ar: string };
type Area = { id: number; city_id: number; name_ar: string; is_active: boolean };

export default function Areas() {
  const { isSuper } = useAdmin();
  const [gov, setGov] = useState("");
  const [city, setCity] = useState("");
  const [newCity, setNewCity] = useState("");
  const [newArea, setNewArea] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const d = useLoad(async () => {
    const sb = supabase();
    const [g, c, a] = await Promise.all([sb.from("governorates").select("id, name_ar").order("id"), sb.from("cities").select("id, governorate_id, name_ar").order("name_ar"), sb.from("areas").select("id, city_id, name_ar, is_active").order("name_ar")]);
    return { g: must(g) as Gov[], c: must(c) as City[], a: must(a) as Area[] };
  }, []);
  const run = async (p: PromiseLike<{ error: unknown }>) => {
    const { error } = await p;
    if (error) return setErr(errText(error)), false;
    setErr(null); d.reload(); return true;
  };
  if (d.loading && !d.data) return <Loading />;
  if (!d.data) return <ErrorBox onRetry={d.reload}>{d.error}</ErrorBox>;
  const cities = d.data.c.filter((c) => !gov || c.governorate_id === Number(gov));
  const areas = d.data.a.filter((a) => (city ? a.city_id === Number(city) : cities.some((c) => c.id === a.city_id)));
  return (
    <>
      <PageHead title="المناطق" sub="المحافظات والمدن والمناطق التي يختار منها العملاء والصيدليات. ابدأ بمنطقة الإطلاق التجريبي وفعّل غيرها تدريجيًا." />
      {err && <ErrorBox>{err}</ErrorBox>}
      <div className="flex flex-wrap gap-2">
        <select aria-label="المحافظة" value={gov} onChange={(e) => { setGov(e.target.value); setCity(""); }} className={inputCls + " w-auto py-2"}><option value="">كل المحافظات</option>{d.data.g.map((g) => <option key={g.id} value={g.id}>{g.name_ar}</option>)}</select>
        <select aria-label="المدينة" value={city} onChange={(e) => setCity(e.target.value)} className={inputCls + " w-auto py-2"}><option value="">كل المدن</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}</select>
      </div>
      {isSuper && (
        <Card className="grid gap-3 md:grid-cols-2">
          <form onSubmit={async (e) => { e.preventDefault(); if (gov && newCity.trim() && (await run(supabase().from("cities").insert({ governorate_id: Number(gov), name_ar: newCity.trim() })))) setNewCity(""); }} className="flex items-end gap-2">
            <Field label="مدينة جديدة (اختر المحافظة أولًا)" id="nc"><input id="nc" value={newCity} onChange={(e) => setNewCity(e.target.value)} className={inputCls} /></Field>
            <Button className="py-2.5" disabled={!gov}>إضافة</Button>
          </form>
          <form onSubmit={async (e) => { e.preventDefault(); if (city && newArea.trim() && (await run(supabase().from("areas").insert({ city_id: Number(city), name_ar: newArea.trim(), is_active: true })))) setNewArea(""); }} className="flex items-end gap-2">
            <Field label="منطقة جديدة (اختر المدينة أولًا)" id="na"><input id="na" value={newArea} onChange={(e) => setNewArea(e.target.value)} className={inputCls} /></Field>
            <Button className="py-2.5" disabled={!city}>إضافة</Button>
          </form>
        </Card>
      )}
      <Table head={["المنطقة", "المدينة", "المحافظة", "الحالة", ""]} minWidth={560}>
        {areas.map((a) => {
          const c = d.data!.c.find((x) => x.id === a.city_id);
          return (
            <tr key={a.id}>
              <td className="font-semibold">{a.name_ar}</td><td>{c?.name_ar}</td><td>{d.data!.g.find((g) => g.id === c?.governorate_id)?.name_ar}</td>
              <td><Badge tone={a.is_active ? "ok" : "neutral"}>{a.is_active ? "مفعلة" : "غير مفعلة"}</Badge></td>
              <td>{isSuper && <button onClick={() => run(supabase().from("areas").update({ is_active: !a.is_active }).eq("id", a.id))} className="text-sm text-brand">{a.is_active ? "إيقاف" : "تفعيل"}</button>}</td>
            </tr>
          );
        })}
      </Table>
      {areas.length === 0 && <p className="text-sm text-muted">لا توجد مناطق في هذا الاختيار بعد.</p>}
    </>
  );
}

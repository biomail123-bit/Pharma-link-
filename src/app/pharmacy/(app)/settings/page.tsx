"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useAreas } from "@/lib/area";
import { useLoad, must } from "@/lib/data";
import { usePharmacy } from "@/lib/pharmacy";
import { DELIVERY_METHOD_LABEL, PAYMENT_LABEL, errText } from "@/lib/format";
import { PageHead } from "@/components/staff-shell";
import { Button, Card, Empty, ErrorBox, Field, Loading, cx, inputCls } from "@/components/ui";

type Hours = Record<string, { open: string; close: string } | null>;
type Ph = {
  id: string; name_ar: string; phone: string; whatsapp: string | null; email: string | null; address_line: string; area_id: number; license_number: string | null;
  working_hours: Hours; is_24h: boolean; pickup_enabled: boolean; delivery_enabled: boolean; delivery_fee: number; free_delivery_min: number | null; delivery_eta_min: number | null;
  delivery_methods: string[]; delivery_notes: string | null; payment_methods: string[]; instapay_address: string | null; wallet_number: string | null;
};
type Svc = { area_id: number; delivery_fee: number | null; eta_min: number | null };
const DAYS: [string, string][] = [["sat", "السبت"], ["sun", "الأحد"], ["mon", "الإثنين"], ["tue", "الثلاثاء"], ["wed", "الأربعاء"], ["thu", "الخميس"], ["fri", "الجمعة"]];

export default function Settings() {
  const { ph: me, isManager } = usePharmacy();
  const { areas } = useAreas();
  const data = useLoad(async () => {
    const [p, s] = await Promise.all([
      supabase().from("pharmacies").select("id, name_ar, phone, whatsapp, email, address_line, area_id, license_number, working_hours, is_24h, pickup_enabled, delivery_enabled, delivery_fee, free_delivery_min, delivery_eta_min, delivery_methods, delivery_notes, payment_methods, instapay_address, wallet_number").eq("id", me.id).single(),
      supabase().from("pharmacy_service_areas").select("area_id, delivery_fee, eta_min").eq("pharmacy_id", me.id),
    ]);
    return { p: must(p) as Ph, svc: must(s) as Svc[] };
  }, [me.id]);
  const [f, setF] = useState<Ph | null>(null);
  const [svc, setSvc] = useState<Svc[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const v = f ?? data.data?.p ?? null;
  const sv = svc ?? data.data?.svc ?? [];

  if (!isManager) return <Empty title="الإعدادات للمالك أو المدير فقط" />;
  if (data.loading && !data.data) return <Loading />;
  if (data.error || !v) return <ErrorBox onRetry={data.reload}>{data.error ?? "تعذر التحميل"}</ErrorBox>;
  const up = (patch: Partial<Ph>) => setF({ ...v, ...patch });
  const toggleIn = (arr: string[], x: string) => (arr.includes(x) ? arr.filter((y) => y !== x) : [...arr, x]);

  const save = async () => {
    setMsg(null);
    if (!v.pickup_enabled && !v.delivery_enabled) return setMsg({ ok: false, text: "فعّل الاستلام أو التوصيل على الأقل" });
    if (!v.payment_methods.length) return setMsg({ ok: false, text: "اختر طريقة دفع واحدة على الأقل" });
    if (v.payment_methods.includes("instapay") && !v.instapay_address?.trim()) return setMsg({ ok: false, text: "اكتب عنوان إنستاباي أو ألغِ اختياره" });
    if (v.payment_methods.includes("wallet") && !v.wallet_number?.trim()) return setMsg({ ok: false, text: "اكتب رقم المحفظة أو ألغِ اختيارها" });
    if (v.delivery_enabled && !v.delivery_methods.length) return setMsg({ ok: false, text: "اختر طريقة توصيل واحدة على الأقل" });
    setBusy(true);
    const sb = supabase();
    const { id, area_id, license_number, ...rest } = v;
    void area_id; void license_number; // only the platform admin may change these
    const { error } = await sb.from("pharmacies").update({ ...rest, whatsapp: rest.whatsapp || null, email: rest.email || null, instapay_address: rest.instapay_address || null, wallet_number: rest.wallet_number || null, delivery_notes: rest.delivery_notes || null }).eq("id", id);
    if (error) { setBusy(false); return setMsg({ ok: false, text: errText(error) }); }
    if (svc) {
      const old = data.data!.svc.map((s) => s.area_id);
      const removed = old.filter((a) => !svc.some((s) => s.area_id === a));
      if (removed.length) await sb.from("pharmacy_service_areas").delete().eq("pharmacy_id", id).in("area_id", removed);
      if (svc.length) {
        const { error: e2 } = await sb.from("pharmacy_service_areas").upsert(svc.map((s) => ({ ...s, pharmacy_id: id })), { onConflict: "pharmacy_id,area_id" });
        if (e2) { setBusy(false); return setMsg({ ok: false, text: errText(e2) }); }
      }
    }
    setBusy(false); setF(null); setSvc(null); data.reload();
    setMsg({ ok: true, text: "تم حفظ الإعدادات" });
  };

  const num = (s: string) => (s === "" ? null : Number(s));
  return (
    <>
      <PageHead title="إعدادات الصيدلية" sub={`رقم الترخيص ${v.license_number ?? "—"} · المنطقة والترخيص يعدّلهما فريق المنصة فقط`} action={<Button busy={busy} onClick={save}>حفظ التغييرات</Button>} />
      {msg && <p role="status" className={cx("rounded-xl p-3 text-sm", msg.ok ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger")}>{msg.text}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="grid gap-3 md:grid-cols-2">
          <h3 className="font-bold md:col-span-2">البيانات الأساسية</h3>
          <Field label="اسم الصيدلية" id="n"><input id="n" value={v.name_ar} onChange={(e) => up({ name_ar: e.target.value })} className={inputCls} /></Field>
          <Field label="الهاتف" id="p"><input id="p" dir="ltr" value={v.phone} onChange={(e) => up({ phone: e.target.value })} className={inputCls} /></Field>
          <Field label="واتساب" id="w"><input id="w" dir="ltr" value={v.whatsapp ?? ""} onChange={(e) => up({ whatsapp: e.target.value })} className={inputCls} /></Field>
          <Field label="البريد" id="em"><input id="em" dir="ltr" value={v.email ?? ""} onChange={(e) => up({ email: e.target.value })} className={inputCls} /></Field>
          <div className="md:col-span-2"><Field label="العنوان" id="ad"><input id="ad" value={v.address_line} onChange={(e) => up({ address_line: e.target.value })} className={inputCls} /></Field></div>
        </Card>

        <Card className="flex flex-col gap-2">
          <h3 className="font-bold">مواعيد العمل</h3>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.is_24h} onChange={(e) => up({ is_24h: e.target.checked })} /> تعمل 24 ساعة</label>
          {!v.is_24h && DAYS.map(([k, l]) => {
            const d = v.working_hours?.[k] ?? null;
            return (
              <div key={k} className="flex items-center gap-2 text-sm">
                <label className="flex w-28 items-center gap-1.5"><input type="checkbox" checked={!!d} onChange={(e) => up({ working_hours: { ...v.working_hours, [k]: e.target.checked ? { open: "09:00", close: "23:00" } : null } })} /> {l}</label>
                {d ? (
                  <>
                    <input aria-label={`فتح ${l}`} type="time" value={d.open} onChange={(e) => up({ working_hours: { ...v.working_hours, [k]: { ...d, open: e.target.value } } })} className="rounded-lg border border-[#cfd9d5] px-2 py-1" />
                    <span>إلى</span>
                    <input aria-label={`غلق ${l}`} type="time" value={d.close === "24:00" ? "23:59" : d.close} onChange={(e) => up({ working_hours: { ...v.working_hours, [k]: { ...d, close: e.target.value } } })} className="rounded-lg border border-[#cfd9d5] px-2 py-1" />
                  </>
                ) : <span className="text-muted">مغلق</span>}
              </div>
            );
          })}
        </Card>

        <Card className="flex flex-col gap-3">
          <h3 className="font-bold">الاستلام والتوصيل</h3>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.pickup_enabled} onChange={(e) => up({ pickup_enabled: e.target.checked })} /> الاستلام من الصيدلية</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.delivery_enabled} onChange={(e) => up({ delivery_enabled: e.target.checked })} /> التوصيل</label>
          {v.delivery_enabled && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <Field label="رسوم التوصيل (منطقتك)" id="df"><input id="df" type="number" min="0" value={v.delivery_fee} onChange={(e) => up({ delivery_fee: Number(e.target.value) })} className={inputCls} /></Field>
                <Field label="مجاني فوق (اختياري)" id="fm"><input id="fm" type="number" min="0" value={v.free_delivery_min ?? ""} onChange={(e) => up({ free_delivery_min: num(e.target.value) })} className={inputCls} /></Field>
                <Field label="الوقت المتوقع (دقيقة)" id="eta"><input id="eta" type="number" min="0" value={v.delivery_eta_min ?? ""} onChange={(e) => up({ delivery_eta_min: num(e.target.value) })} className={inputCls} /></Field>
              </div>
              <div className="flex flex-wrap gap-3 text-sm">
                <span className="font-medium">طرق التوصيل:</span>
                {Object.entries(DELIVERY_METHOD_LABEL).map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={v.delivery_methods.includes(k)} onChange={() => up({ delivery_methods: toggleIn(v.delivery_methods, k) })} /> {l}</label>)}
              </div>
              <Field label="ملاحظات التوصيل" id="dn"><input id="dn" value={v.delivery_notes ?? ""} onChange={(e) => up({ delivery_notes: e.target.value })} className={inputCls} /></Field>
              <h4 className="mt-1 font-semibold">مناطق توصيل إضافية</h4>
              {sv.map((s, i) => (
                <div key={s.area_id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-32">{areas?.find((a) => a.id === s.area_id)?.name ?? s.area_id}</span>
                  <input aria-label="رسوم" type="number" placeholder="الرسوم" value={s.delivery_fee ?? ""} onChange={(e) => setSvc(sv.map((x, j) => (j === i ? { ...x, delivery_fee: num(e.target.value) } : x)))} className="w-24 rounded-lg border border-[#cfd9d5] px-2 py-1" />
                  <input aria-label="الوقت" type="number" placeholder="دقيقة" value={s.eta_min ?? ""} onChange={(e) => setSvc(sv.map((x, j) => (j === i ? { ...x, eta_min: num(e.target.value) } : x)))} className="w-20 rounded-lg border border-[#cfd9d5] px-2 py-1" />
                  <button onClick={() => setSvc(sv.filter((_, j) => j !== i))} className="text-danger">حذف</button>
                </div>
              ))}
              <select aria-label="إضافة منطقة" value="" onChange={(e) => e.target.value && setSvc([...sv, { area_id: Number(e.target.value), delivery_fee: null, eta_min: null }])} className={inputCls + " max-w-xs"}>
                <option value="">+ إضافة منطقة</option>
                {areas?.filter((a) => a.id !== v.area_id && !sv.some((s) => s.area_id === a.id)).map((a) => <option key={a.id} value={a.id}>{a.name} – {a.city}</option>)}
              </select>
            </>
          )}
        </Card>

        <Card className="flex flex-col gap-3">
          <h3 className="font-bold">طرق الدفع</h3>
          <p className="text-xs text-muted">العميل يدفع لك مباشرة. بيانات التحويل تظهر للعميل فقط بعد قبولك للطلب، وأنت تؤكد استلام المبلغ يدويًا.</p>
          {Object.entries(PAYMENT_LABEL).map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.payment_methods.includes(k)} onChange={() => up({ payment_methods: toggleIn(v.payment_methods, k) })} /> {l}</label>)}
          {v.payment_methods.includes("instapay") && <Field label="عنوان إنستاباي" id="ip"><input id="ip" dir="ltr" value={v.instapay_address ?? ""} onChange={(e) => up({ instapay_address: e.target.value })} placeholder="name@instapay" className={inputCls} /></Field>}
          {v.payment_methods.includes("wallet") && <Field label="رقم المحفظة" id="wl"><input id="wl" dir="ltr" value={v.wallet_number ?? ""} onChange={(e) => up({ wallet_number: e.target.value })} placeholder="010xxxxxxxx" className={inputCls} /></Field>}
        </Card>
      </div>
    </>
  );
}

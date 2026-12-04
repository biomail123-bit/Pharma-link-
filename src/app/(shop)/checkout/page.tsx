"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLoad, must } from "@/lib/data";
import { cartSubtotal, clearCart, useCart } from "@/lib/cart";
import { egp, errText, PAYMENT_LABEL } from "@/lib/format";
import { AddressForm, addressText, type Address } from "@/components/address-form";
import { BackHeader, Button, Card, Empty, ErrorBox, Field, Loading, cx, inputCls } from "@/components/ui";

type Pharm = { id: string; name_ar: string; address_line: string; area_id: number; pickup_enabled: boolean; delivery_enabled: boolean; delivery_fee: number; free_delivery_min: number | null; delivery_eta_min: number | null; payment_methods: string[]; areas: { name_ar: string } | null };
type Svc = { area_id: number; delivery_fee: number | null; eta_min: number | null };
const PAY_HINT: Record<string, string> = {
  cash: "تدفع للمندوب أو في الصيدلية عند الاستلام.",
  instapay: "بعد قبول الصيدلية للطلب يظهر لك عنوان إنستاباي الخاص بها لتحويل المبلغ النهائي.",
  wallet: "بعد قبول الصيدلية للطلب يظهر لك رقم المحفظة لتحويل المبلغ النهائي.",
};

export default function CheckoutPage() {
  const router = useRouter();
  const cart = useCart();
  const { user, profile, loading: authLoading, reloadProfile } = useAuth();
  const [modeSel, setMode] = useState<"delivery" | "pickup" | null>(null);
  const [addrSel, setAddr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [paySel, setPay] = useState<string>("cash");
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login?next=/checkout");
  }, [authLoading, user, router]);

  const ph = useLoad(async () => {
    if (!cart.pharmacyId) return null;
    const [p, s] = await Promise.all([
      supabase().from("pharmacies").select("id, name_ar, address_line, area_id, pickup_enabled, delivery_enabled, delivery_fee, free_delivery_min, delivery_eta_min, payment_methods, areas!pharmacies_area_id_fkey(name_ar)").eq("id", cart.pharmacyId).maybeSingle(),
      supabase().from("pharmacy_service_areas").select("area_id, delivery_fee, eta_min").eq("pharmacy_id", cart.pharmacyId),
    ]);
    return { p: must(p) as unknown as Pharm | null, svc: must(s) as Svc[] };
  }, [cart.pharmacyId]);
  const addrs = useLoad(async () => {
    if (!user) return [] as Address[];
    return must(await supabase().from("customer_addresses").select("id, label, area_id, address_line, building, floor, apartment, landmark, is_default, areas(name_ar)").order("is_default", { ascending: false })) as unknown as Address[];
  }, [user?.id]);

  const P = ph.data?.p;
  const mode = modeSel ?? (P ? (P.delivery_enabled ? "delivery" : "pickup") : null);
  const pay = P && !P.payment_methods.includes(paySel) ? P.payment_methods[0] ?? "cash" : paySel;
  const addr = addrSel ?? addrs.data?.[0]?.id ?? null;

  const sub = cartSubtotal(cart);
  const chosen = addrs.data?.find((a) => a.id === addr);
  const fee = useMemo(() => {
    if (!P || mode !== "delivery" || !chosen) return { fee: 0, eta: null as number | null, ok: true };
    let f: number | null = null, eta = P.delivery_eta_min;
    if (chosen.area_id === P.area_id) f = Number(P.delivery_fee);
    else {
      const s = ph.data?.svc.find((x) => x.area_id === chosen.area_id);
      if (!s) return { fee: 0, eta: null, ok: false };
      f = s.delivery_fee != null ? Number(s.delivery_fee) : Number(P.delivery_fee);
      eta = s.eta_min ?? eta;
    }
    if (P.free_delivery_min != null && sub >= Number(P.free_delivery_min)) f = 0;
    return { fee: f ?? 0, eta, ok: true };
  }, [P, mode, chosen, ph.data, sub]);

  const place = async () => {
    setErr(null);
    if (!P || !mode) return;
    if (mode === "delivery" && !chosen) return setErr("اختر أو أضف عنوان التوصيل");
    if (mode === "delivery" && !fee.ok) return setErr("الصيدلية لا توصل إلى هذا العنوان، اختر الاستلام أو عنوانًا آخر");
    setBusy(true);
    if (!profile?.full_name) {
      if (name.trim().length < 3) { setBusy(false); return setErr("اكتب اسمك"); }
      const { error } = await supabase().from("profiles").update({ full_name: name.trim() }).eq("id", user!.id);
      if (error) { setBusy(false); return setErr(errText(error)); }
      await reloadProfile();
    }
    const { data, error } = await supabase().rpc("place_order", {
      p_pharmacy: P.id, p_fulfillment: mode, p_items: cart.items.map((i) => ({ product_id: i.productId, quantity: i.qty })),
      p_payment: pay, p_address: mode === "delivery" ? chosen!.id : null, p_note: note.trim() || null, p_replaces_order: cart.replacesOrderId ?? null,
    });
    setBusy(false);
    if (error) return setErr(errText(error));
    clearCart();
    router.replace(`/orders/${data}`);
  };

  if (authLoading || !user) return <><BackHeader title="إتمام الطلب" /><Loading /></>;
  if (!cart.items.length) return <><BackHeader title="إتمام الطلب" /><div className="p-4"><Empty title="السلة فارغة" action={<Link href="/search" className="font-semibold text-brand">ابدأ البحث</Link>} /></div></>;
  if (ph.loading) return <><BackHeader title="إتمام الطلب" /><Loading /></>;
  if (ph.error || !P) return <><BackHeader title="إتمام الطلب" /><div className="p-4"><ErrorBox onRetry={ph.reload}>{ph.error ?? "الصيدلية غير متاحة حاليًا"}</ErrorBox></div></>;

  const opt = (on: boolean) => cx("flex-1 rounded-xl border px-3 py-3 text-center text-sm font-semibold", on ? "border-brand bg-brand-soft text-brand" : "border-line bg-white");
  return (
    <main>
      <BackHeader title="إتمام الطلب" href="/cart" />
      <div className="flex flex-col gap-4 p-4">
        <Card>
          <p className="text-xs text-muted">الصيدلية</p>
          <p className="font-bold">{P.name_ar}</p>
          <p className="text-xs text-muted">{P.address_line}{P.areas && ` · ${P.areas.name_ar}`}</p>
        </Card>

        <section className="flex flex-col gap-2">
          <h2 className="font-bold">طريقة الاستلام</h2>
          <div className="flex gap-2" role="radiogroup">
            <button role="radio" aria-checked={mode === "delivery"} disabled={!P.delivery_enabled} onClick={() => setMode("delivery")} className={cx(opt(mode === "delivery"), "disabled:opacity-40")}>توصيل</button>
            <button role="radio" aria-checked={mode === "pickup"} disabled={!P.pickup_enabled} onClick={() => setMode("pickup")} className={cx(opt(mode === "pickup"), "disabled:opacity-40")}>استلام من الصيدلية</button>
          </div>
        </section>

        {mode === "delivery" && (
          <section className="flex flex-col gap-2">
            <h2 className="font-bold">عنوان التوصيل</h2>
            {addrs.data?.map((a) => (
              <label key={a.id} className={cx("flex cursor-pointer items-start gap-2 rounded-xl border bg-white p-3 text-sm", addr === a.id ? "border-brand" : "border-line")}>
                <input type="radio" name="addr" checked={addr === a.id} onChange={() => setAddr(a.id)} className="mt-1" />
                <span><b>{a.label ?? "عنوان"}</b> · {a.areas?.name_ar}<br /><span className="text-muted">{addressText(a)}</span></span>
              </label>
            ))}
            {adding ? (
              <Card><AddressForm onSaved={(a) => { setAdding(false); addrs.setData([...(addrs.data ?? []), a]); setAddr(a.id); }} onCancel={() => setAdding(false)} /></Card>
            ) : (
              <button onClick={() => setAdding(true)} className="rounded-xl border border-dashed border-brand py-3 text-sm font-semibold text-brand">+ إضافة عنوان جديد</button>
            )}
            {chosen && !fee.ok && <ErrorBox>الصيدلية لا توصل إلى {chosen.areas?.name_ar}. اختر الاستلام أو عنوانًا آخر.</ErrorBox>}
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="font-bold">طريقة الدفع</h2>
          {P.payment_methods.map((m) => (
            <label key={m} className={cx("flex cursor-pointer items-start gap-2 rounded-xl border bg-white p-3 text-sm", pay === m ? "border-brand" : "border-line")}>
              <input type="radio" name="pay" checked={pay === m} onChange={() => setPay(m)} className="mt-1" />
              <span><b>{PAYMENT_LABEL[m] ?? m}</b><br /><span className="text-muted">{PAY_HINT[m]}</span></span>
            </label>
          ))}
          <p className="text-xs text-muted">الدفع يتم مباشرة للصيدلية. المنصة لا تستلم أي مبالغ.</p>
        </section>

        {!profile?.full_name && (
          <Field label="اسمك" id="c-name"><input id="c-name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
        )}
        <Field label="ملاحظة للصيدلية (اختياري)" id="c-note" hint="لا تكتب بيانات صحية أو تشخيصات.">
          <textarea id="c-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputCls} />
        </Field>

        <Card className="flex flex-col gap-1 text-sm">
          {cart.items.map((i) => (
            <div key={i.productId} className="flex justify-between gap-2"><span className="truncate">{i.qty} × {i.name}</span><span className="num">{egp(i.qty * i.price)}</span></div>
          ))}
          <hr className="my-1 border-line" />
          <div className="flex justify-between"><span>المنتجات</span><span className="num">{egp(sub)}</span></div>
          {mode === "delivery" && <div className="flex justify-between"><span>التوصيل{fee.eta ? ` (≈ ${fee.eta} دقيقة)` : ""}</span><span className="num">{fee.ok ? (fee.fee ? egp(fee.fee) : "مجاني") : "—"}</span></div>}
          <div className="flex justify-between text-base font-bold"><span>الإجمالي التقديري</span><span className="num">{egp(sub + (mode === "delivery" ? fee.fee : 0))}</span></div>
        </Card>
        <p className="rounded-xl bg-brand-soft p-3 text-xs text-brand">الطلب لا يكون مؤكدًا إلا بعد قبول الصيدلية. الصيدلية ستؤكد توفر كل منتج والسعر النهائي، وستصلك إشعارات بكل تحديث.</p>
        {err && <ErrorBox>{err}</ErrorBox>}
        <Button block busy={busy} onClick={place}>إرسال الطلب للصيدلية</Button>
      </div>
    </main>
  );
}

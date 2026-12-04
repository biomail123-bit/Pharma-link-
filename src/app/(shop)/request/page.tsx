"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/auth";
import { useLoad, must } from "@/lib/data";
import { useArea } from "@/lib/area";
import { clearCart, useCart } from "@/lib/cart";
import { errText, PAYMENT_LABEL } from "@/lib/format";
import { AddressForm, addressText, type Address } from "@/components/address-form";
import { AreaPicker } from "@/components/area-picker";
import { BackHeader, Button, Card, Empty, ErrorBox, Field, Loading, cx, inputCls } from "@/components/ui";

const PAY_HINT: Record<string, string> = {
  cash: "تدفع للمندوب أو في الصيدلية عند الاستلام. مفيش أي خطوة زيادة.",
  instapay: "بعد ما توافق على الصيدلية يظهرلك عنوان إنستاباي بتاعها، وتحوّل المبلغ النهائي مرة واحدة.",
  wallet: "بعد ما توافق على الصيدلية يظهرلك رقم المحفظة، وتحوّل المبلغ النهائي مرة واحدة.",
};

/** Checkout for "request from the nearest available pharmacy". */
export default function RequestPage() {
  const router = useRouter();
  const cart = useCart();
  const area = useArea();
  const { user, profile, loading: authLoading, reloadProfile } = useAuth();
  const [mode, setMode] = useState<"delivery" | "pickup">("delivery");
  const [addrSel, setAddr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pay, setPay] = useState("cash");
  const [useMax, setUseMax] = useState(false);
  const [max, setMax] = useState("");
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login?next=/request");
  }, [authLoading, user, router]);

  const addrs = useLoad(async () => {
    if (!user) return [] as Address[];
    return must(await supabase().from("customer_addresses").select("id, label, area_id, address_line, building, floor, apartment, landmark, is_default, areas(name_ar)").order("is_default", { ascending: false })) as unknown as Address[];
  }, [user?.id]);
  const addr = addrSel ?? addrs.data?.[0]?.id ?? null;
  const chosen = addrs.data?.find((a) => a.id === addr);

  const send = async () => {
    setErr(null);
    if (mode === "delivery" && !chosen) return setErr("اختر أو أضف عنوان التوصيل");
    if (mode === "pickup" && !area) return setErr("اختر منطقتك عشان نبعت الطلب للصيدليات القريبة منك");
    const maxNum = useMax ? Number(max) : null;
    if (useMax && (!maxNum || maxNum <= 0)) return setErr("اكتب أقصى مبلغ توافق عليه، أو الغِ الاختيار");
    setBusy(true);
    if (!profile?.full_name) {
      if (name.trim().length < 3) { setBusy(false); return setErr("اكتب اسمك"); }
      const { error } = await supabase().from("profiles").update({ full_name: name.trim() }).eq("id", user!.id);
      if (error) { setBusy(false); return setErr(errText(error)); }
      await reloadProfile();
    }
    const { data, error } = await supabase().rpc("create_order_request", {
      p_fulfillment: mode, p_items: cart.items.map((i) => ({ product_id: i.productId, quantity: i.qty })), p_payment: pay,
      p_area: mode === "pickup" ? area!.id : null, p_address: mode === "delivery" ? chosen!.id : null,
      p_note: note.trim() || null, p_max_total: maxNum,
    });
    setBusy(false);
    if (error) return setErr(errText(error));
    clearCart();
    router.replace(`/requests/${data}`);
  };

  if (authLoading || !user) return <><BackHeader title="اطلب من أقرب صيدلية" /><Loading /></>;
  if (!cart.items.length) return <><BackHeader title="اطلب من أقرب صيدلية" /><div className="p-4"><Empty title="السلة فارغة" action={<Link href="/search" className="font-semibold text-brand">ابدأ البحث</Link>} /></div></>;

  const opt = (on: boolean) => cx("flex-1 rounded-xl border px-3 py-3 text-center text-sm font-semibold", on ? "border-brand bg-brand-soft text-brand" : "border-line bg-white");
  return (
    <main>
      <BackHeader title="اطلب من أقرب صيدلية" href="/cart" />
      <div className="flex flex-col gap-4 p-4">
        <Card className="flex flex-col gap-1 bg-brand-soft text-sm text-brand">
          <p className="font-bold">إزاي بيشتغل؟</p>
          <p>١. طلبك يتبعت لكل الصيدليات القريبة منك مرة واحدة، من غير اسمك أو رقمك.</p>
          <p>٢. أول صيدلية تأكد التوفر والسعر يظهرلك اسمها والإجمالي النهائي.</p>
          <p>٣. توافق بضغطة، أو ترفض فيروح للصيدلية اللي بعدها. مفيش طلب بيتحوّل لصيدلية إنت ما وافقتش عليها.</p>
        </Card>

        <section className="flex flex-col gap-2">
          <h2 className="font-bold">طريقة الاستلام</h2>
          <div className="flex gap-2" role="radiogroup">
            <button role="radio" aria-checked={mode === "delivery"} onClick={() => setMode("delivery")} className={opt(mode === "delivery")}>توصيل</button>
            <button role="radio" aria-checked={mode === "pickup"} onClick={() => setMode("pickup")} className={opt(mode === "pickup")}>استلام من الصيدلية</button>
          </div>
        </section>

        {mode === "delivery" ? (
          <section className="flex flex-col gap-2">
            <h2 className="font-bold">عنوان التوصيل</h2>
            {addrs.loading && <Loading />}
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
            <p className="text-xs text-muted">العنوان يظهر للصيدلية بس بعد ما توافق عليها.</p>
          </section>
        ) : (
          <section className="flex flex-col gap-2">
            <h2 className="font-bold">منطقتك</h2>
            <Card className="text-sm"><AreaPicker /></Card>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="font-bold">طريقة الدفع</h2>
          {(["cash", "instapay", "wallet"] as const).map((m) => (
            <label key={m} className={cx("flex cursor-pointer items-start gap-2 rounded-xl border bg-white p-3 text-sm", pay === m ? "border-brand" : "border-line")}>
              <input type="radio" name="pay" checked={pay === m} onChange={() => setPay(m)} className="mt-1" />
              <span><b>{PAYMENT_LABEL[m]}</b><br /><span className="text-muted">{PAY_HINT[m]}</span></span>
            </label>
          ))}
          <p className="text-xs text-muted">الطلب يروح بس للصيدليات اللي بتقبل طريقة الدفع دي. الدفع مباشرة للصيدلية.</p>
        </section>

        <section className="flex flex-col gap-2">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={useMax} onChange={(e) => setUseMax(e.target.checked)} className="mt-1" />
            <span><b>أكّد تلقائيًا لو السعر في حدود مبلغ معيّن (اختياري)</b><br /><span className="text-muted">لو أول صيدلية عندها كل المنتجات والإجمالي مع التوصيل أقل من أو يساوي المبلغ ده، الطلب يتأكد على طول من غير ما تستنى.</span></span>
          </label>
          {useMax && (
            <Field label="أقصى إجمالي (ج.م)" id="r-max">
              <input id="r-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value.replace(/[^0-9.]/g, ""))} className={inputCls} />
            </Field>
          )}
        </section>

        {!profile?.full_name && (
          <Field label="اسمك" id="r-name"><input id="r-name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
        )}
        <Field label="ملاحظة للصيدلية (اختياري)" id="r-note" hint="لا تكتب بيانات صحية أو تشخيصات.">
          <textarea id="r-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputCls} />
        </Field>

        <Card className="flex flex-col gap-1 text-sm">
          {cart.items.map((i) => (
            <div key={i.productId} className="flex justify-between gap-2"><span className="truncate">{i.qty} × {i.name}</span></div>
          ))}
          <hr className="my-1 border-line" />
          <p className="text-xs text-muted">الأسعار ورسوم التوصيل تحددها الصيدلية اللي تقبل، وتشوفها قبل ما توافق.</p>
        </Card>
        {err && <ErrorBox>{err}</ErrorBox>}
        <Button block busy={busy} onClick={send}>ابعت للصيدليات القريبة</Button>
      </div>
    </main>
  );
}

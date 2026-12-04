"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useAreas } from "@/lib/area";
import { errText } from "@/lib/format";
import { Button, ErrorBox, Field, inputCls } from "./ui";

export type Address = { id: string; label: string | null; area_id: number; address_line: string; building: string | null; floor: string | null; apartment: string | null; landmark: string | null; is_default: boolean; areas?: { name_ar: string } | null };

export function AddressForm({ initial, onSaved, onCancel }: { initial?: Address; onSaved: (a: Address) => void; onCancel?: () => void }) {
  const { areas } = useAreas();
  const [f, setF] = useState({
    label: initial?.label ?? "المنزل", area_id: initial?.area_id ? String(initial.area_id) : "", address_line: initial?.address_line ?? "",
    building: initial?.building ?? "", floor: initial?.floor ?? "", apartment: initial?.apartment ?? "", landmark: initial?.landmark ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (!f.area_id) return setErr("اختر المنطقة");
    if (f.address_line.trim().length < 5) return setErr("اكتب العنوان بالتفصيل (الشارع والعلامة المميزة)");
    setBusy(true); setErr(null);
    const sb = supabase();
    const { data: u } = await sb.auth.getUser();
    if (!u.user) { setBusy(false); return setErr("سجّل الدخول أولًا"); }
    const row = {
      label: f.label.trim() || null, area_id: Number(f.area_id), address_line: f.address_line.trim(), building: f.building.trim() || null,
      floor: f.floor.trim() || null, apartment: f.apartment.trim() || null, landmark: f.landmark.trim() || null,
    };
    const q = initial
      ? sb.from("customer_addresses").update(row).eq("id", initial.id)
      : sb.from("customer_addresses").insert({ ...row, customer_id: u.user.id, is_default: false });
    const { data, error } = await q.select("id, label, area_id, address_line, building, floor, apartment, landmark, is_default, areas(name_ar)").single();
    setBusy(false);
    if (error) return setErr(errText(error));
    onSaved(data as unknown as Address);
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col gap-3">
      <Field label="اسم العنوان" id="a-label"><input id="a-label" value={f.label} onChange={set("label")} placeholder="المنزل / العمل" className={inputCls} /></Field>
      <Field label="المنطقة" id="a-area">
        <select id="a-area" value={f.area_id} onChange={set("area_id")} className={inputCls}>
          <option value="">اختر المنطقة</option>
          {areas?.map((a) => <option key={a.id} value={a.id}>{a.name} – {a.city}</option>)}
        </select>
      </Field>
      <Field label="العنوان" id="a-line"><input id="a-line" value={f.address_line} onChange={set("address_line")} placeholder="اسم الشارع ورقم العقار" className={inputCls} /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="عمارة" id="a-b"><input id="a-b" value={f.building} onChange={set("building")} className={inputCls} /></Field>
        <Field label="دور" id="a-f"><input id="a-f" value={f.floor} onChange={set("floor")} className={inputCls} /></Field>
        <Field label="شقة" id="a-ap"><input id="a-ap" value={f.apartment} onChange={set("apartment")} className={inputCls} /></Field>
      </div>
      <Field label="علامة مميزة" id="a-lm"><input id="a-lm" value={f.landmark} onChange={set("landmark")} placeholder="بجوار…" className={inputCls} /></Field>
      {err && <ErrorBox>{err}</ErrorBox>}
      <div className="flex gap-2">
        <Button busy={busy} block>حفظ العنوان</Button>
        {onCancel && <Button type="button" variant="secondary" block onClick={onCancel}>إلغاء</Button>}
      </div>
    </form>
  );
}

export const addressText = (a: Pick<Address, "address_line" | "building" | "floor" | "apartment" | "landmark">) =>
  [a.address_line, a.building && `عمارة ${a.building}`, a.floor && `دور ${a.floor}`, a.apartment && `شقة ${a.apartment}`, a.landmark].filter(Boolean).join("، ");

"use client";
import { supabase } from "./supabase/client";

export type PublicPharmacy = {
  id: string; name_ar: string; logo_url: string | null; phone: string; whatsapp: string | null; area_id: number; address_line: string;
  working_hours: Record<string, { open: string; close: string } | null>; is_24h: boolean; pickup_enabled: boolean; delivery_enabled: boolean;
  delivery_fee: number; free_delivery_min: number | null; delivery_eta_min: number; delivery_notes: string | null;
  rating_avg: number; rating_count: number; is_demo: boolean;
  areas: { name_ar: string } | null;
  pharmacy_service_areas: { area_id: number; delivery_fee: number | null; eta_min: number | null }[];
};

export const PHARMACY_COLS =
  "id, name_ar, logo_url, phone, whatsapp, area_id, address_line, working_hours, is_24h, pickup_enabled, delivery_enabled, delivery_fee, free_delivery_min, delivery_eta_min, delivery_notes, rating_avg, rating_count, is_demo, areas!pharmacies_area_id_fkey(name_ar), pharmacy_service_areas(area_id, delivery_fee, eta_min)";

/** Delivery terms of a pharmacy for an area: null when it does not deliver there. */
export function deliveryTo(p: PublicPharmacy, areaId: number | null | undefined) {
  if (!p.delivery_enabled || areaId == null) return null;
  const s = p.pharmacy_service_areas.find((x) => x.area_id === areaId);
  if (!s && p.area_id !== areaId) return null;
  return { fee: Number(s?.delivery_fee ?? p.delivery_fee), eta: s?.eta_min ?? p.delivery_eta_min, freeMin: p.free_delivery_min != null ? Number(p.free_delivery_min) : null };
}

/** Active pharmacies (RLS only returns active ones), optionally restricted to ids. */
export async function loadPharmacies(ids?: string[]) {
  let q = supabase().from("pharmacies").select(PHARMACY_COLS).order("rating_avg", { ascending: false });
  if (ids) {
    if (ids.length === 0) return [];
    q = q.in("id", ids);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as PublicPharmacy[];
}

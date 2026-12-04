"use client";
import { useEffect, useState } from "react";
import { createLocalStore } from "./store";
import { supabase } from "./supabase/client";

export type Area = { id: number; name: string; city: string };
export const areaStore = createLocalStore<Area | null>("pl.area.v1", null);
export const useArea = areaStore.use;

let areasCache: Area[] | null = null;
export function useAreas() {
  const [areas, setAreas] = useState<Area[] | null>(areasCache);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (areasCache) return;
    supabase()
      .from("areas")
      .select("id, name_ar, cities(name_ar)")
      .eq("is_active", true)
      .order("name_ar")
      .then(({ data, error }) => {
        if (error) return setError(error.message);
        areasCache = (data ?? []).map((a: { id: number; name_ar: string; cities: { name_ar: string } | { name_ar: string }[] | null }) => ({
          id: a.id,
          name: a.name_ar,
          city: Array.isArray(a.cities) ? a.cities[0]?.name_ar ?? "" : a.cities?.name_ar ?? "",
        }));
        setAreas(areasCache);
      });
  }, []);
  return { areas, error };
}

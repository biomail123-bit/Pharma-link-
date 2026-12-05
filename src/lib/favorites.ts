"use client";
import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase/client";

/** The signed-in customer's favorite pharmacy ids, shared by every heart on the page. */
type State = { userId: string | null; ids: Set<string>; ready: boolean };
let state: State = { userId: null, ids: new Set(), ready: false };
const listeners = new Set<() => void>();
const emit = (s: State) => {
  state = s;
  listeners.forEach((l) => l());
};
const EMPTY: State = { userId: null, ids: new Set(), ready: true };
let loading: string | null = null;

async function load(userId: string) {
  if (loading === userId) return;
  loading = userId;
  const { data } = await supabase().from("favorite_pharmacies").select("pharmacy_id").eq("customer_id", userId);
  loading = null;
  emit({ userId, ids: new Set((data ?? []).map((r: { pharmacy_id: string }) => r.pharmacy_id)), ready: true });
}

export function useFavoriteIds(userId: string | null | undefined) {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => EMPTY,
  );
  useEffect(() => {
    // Never reset here: other components may still be checking the session (userId undefined for a moment).
    if (userId && state.userId !== userId) load(userId);
  }, [userId]);
  return userId && s.userId === userId ? s : { ...EMPTY, ready: !userId };
}

/** Add or remove a favorite. Optimistic; rolls back on error. Returns an error message or null. */
export async function toggleFavorite(userId: string, pharmacyId: string): Promise<string | null> {
  const was = state.ids.has(pharmacyId);
  const next = new Set(state.ids);
  if (was) next.delete(pharmacyId);
  else next.add(pharmacyId);
  emit({ userId, ids: next, ready: true });
  const sb = supabase().from("favorite_pharmacies");
  const { error } = was
    ? await sb.delete().eq("customer_id", userId).eq("pharmacy_id", pharmacyId)
    : await sb.insert({ customer_id: userId, pharmacy_id: pharmacyId });
  if (error) {
    const back = new Set(state.ids);
    if (was) back.add(pharmacyId);
    else back.delete(pharmacyId);
    emit({ userId, ids: back, ready: true });
    return error.message;
  }
  return null;
}

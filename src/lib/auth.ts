"use client";
import { useEffect, useState, useCallback } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase/client";

export type Profile = { id: string; full_name: string | null; phone: string | null; email: string | null; default_area_id: number | null; is_active: boolean };

/** Signed-in user + profile. `loading` is true until the first check finishes. */
export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (u: User | null) => {
    if (!u) return setProfile(null);
    const { data } = await supabase().from("profiles").select("id, full_name, phone, email, default_area_id, is_active").eq("id", u.id).maybeSingle();
    setProfile(data as Profile | null);
  }, []);

  useEffect(() => {
    const sb = supabase();
    let alive = true;
    sb.auth.getUser().then(async ({ data }) => {
      if (!alive) return;
      setUser(data.user);
      await loadProfile(data.user);
      if (alive) setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => {
      const u = session?.user ?? null;
      setUser(u);
      loadProfile(u);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  return { user, profile, loading, reloadProfile: () => loadProfile(user) };
}

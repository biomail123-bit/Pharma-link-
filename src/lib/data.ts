"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { errText } from "./format";

/** Run an async loader, with loading / error state and a reload. Re-runs when `deps` change. */
export function useLoad<T>(fn: () => PromiseLike<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  const key = JSON.stringify(deps);
  const run = useCallback(() => {
    const my = ++seq.current;
    setLoading(true);
    setError(null);
    Promise.resolve(fnRef.current()).then(
      (v) => {
        if (my !== seq.current) return;
        setData(v);
        setLoading(false);
      },
      (e) => {
        if (my !== seq.current) return;
        setError(errText(e));
        setLoading(false);
      },
    );
  }, []);
  useEffect(() => {
    // data fetching: loading state is set before the request starts
    // eslint-disable-next-line react-hooks/set-state-in-effect
    run();
  }, [key, run]);
  return { data, error, loading, reload: run, setData };
}

/** Throw Supabase errors so useLoad catches them. */
export function must<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data as T;
}

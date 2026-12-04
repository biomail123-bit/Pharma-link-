"use client";
import { createContext, useContext } from "react";

export const AdminCtx = createContext<{ role: "super_admin" | "support"; isSuper: boolean; userId: string } | null>(null);
export function useAdmin() {
  const c = useContext(AdminCtx);
  if (!c) throw new Error("useAdmin outside admin layout");
  return c;
}

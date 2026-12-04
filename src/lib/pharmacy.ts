"use client";
import { createContext, useContext } from "react";
import { createLocalStore } from "./store";

export type MyPharmacy = { id: string; name_ar: string; role: "owner" | "manager" | "staff"; status: "pending" | "active" | "suspended" | "rejected" };
export type Roles = { user_id: string | null; is_active: boolean; admin_role: "super_admin" | "support" | null; pharmacies: MyPharmacy[] };

export const selectedPharmacy = createLocalStore<string | null>("pl.pharmacy.v1", null);

export const PharmacyCtx = createContext<{ ph: MyPharmacy; roles: Roles; isManager: boolean } | null>(null);
export function usePharmacy() {
  const c = useContext(PharmacyCtx);
  if (!c) throw new Error("usePharmacy outside PharmacyShell");
  return c;
}

export const PHARMACY_STATUS_LABEL: Record<string, string> = { pending: "بانتظار مراجعة الإدارة", active: "نشطة", suspended: "موقوفة", rejected: "مرفوضة" };

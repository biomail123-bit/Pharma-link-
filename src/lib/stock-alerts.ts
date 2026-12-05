import { cairoDate } from "./dates";

export const LOW_STOCK_DEFAULT = 5;
export const EXPIRY_WARN_DAYS = 60;

export const isLow = (r: { quantity: number | null; low_stock_at?: number | null; is_available?: boolean }) =>
  r.quantity != null && r.quantity <= (r.low_stock_at ?? LOW_STOCK_DEFAULT);

/** Days until expiry (negative = expired), or null when no date. */
export function daysToExpiry(expiry: string | null | undefined) {
  if (!expiry) return null;
  const today = new Date(cairoDate() + "T00:00:00Z").getTime();
  return Math.round((new Date(expiry + "T00:00:00Z").getTime() - today) / 86400000);
}
export const expiresSoon = (r: { expiry_date?: string | null }) => {
  const d = daysToExpiry(r.expiry_date);
  return d != null && d <= EXPIRY_WARN_DAYS;
};
export function expiryLabel(expiry: string | null | undefined) {
  const d = daysToExpiry(expiry);
  if (d == null) return null;
  if (d < 0) return { text: "منتهي الصلاحية", tone: "danger" as const };
  if (d === 0) return { text: "بينتهي النهارده", tone: "danger" as const };
  if (d <= 30) return { text: `باقي ${d} يوم`, tone: "danger" as const };
  if (d <= EXPIRY_WARN_DAYS) return { text: `باقي ${d} يوم`, tone: "warn" as const };
  return { text: "صلاحية سليمة", tone: "ok" as const };
}

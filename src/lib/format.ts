export type OrderStatus =
  | "pending" | "accepted" | "rejected" | "preparing"
  | "ready_for_pickup" | "out_for_delivery" | "delivered" | "cancelled";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "في انتظار تأكيد الصيدلية",
  accepted: "تم القبول",
  rejected: "مرفوض",
  preparing: "جاري التجهيز",
  ready_for_pickup: "جاهز للاستلام",
  out_for_delivery: "خرج للتوصيل",
  delivered: "تم التسليم",
  cancelled: "ملغي",
};

export const STATUS_TONE: Record<OrderStatus, "info" | "ok" | "warn" | "danger" | "neutral"> = {
  pending: "warn",
  accepted: "info",
  preparing: "info",
  ready_for_pickup: "info",
  out_for_delivery: "info",
  delivered: "ok",
  rejected: "danger",
  cancelled: "danger",
};

export const ACTIVE_STATUSES: OrderStatus[] = ["pending", "accepted", "preparing", "ready_for_pickup", "out_for_delivery"];

export const PAYMENT_LABEL: Record<string, string> = {
  cash: "كاش عند الاستلام",
  instapay: "إنستاباي",
  wallet: "محفظة إلكترونية",
};
export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  unpaid: "لم يتم الدفع",
  customer_reported: "العميل أبلغ عن تحويل",
  received: "تم استلام المبلغ",
  refunded: "تم الاسترداد",
};
export const DELIVERY_METHOD_LABEL: Record<string, string> = {
  own_staff: "مندوب الصيدلية",
  contracted_company: "شركة توصيل متعاقدة",
  other: "طريقة أخرى معتمدة",
};
export const REG_CLASS_LABEL: Record<string, string> = {
  otc: "بدون روشتة",
  prescription: "يحتاج روشتة",
  controlled: "دواء مراقب",
  supplement: "مكمل غذائي",
  cosmetic: "مستحضر تجميل",
  medical_device: "مستلزم طبي",
  other: "أخرى",
};

const egpFmt = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 });
export function egp(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === "") return "—";
  return `${egpFmt.format(Number(v))} ج.م`;
}
export function num(v: number | string | null | undefined) {
  if (v === null || v === undefined) return "—";
  return egpFmt.format(Number(v));
}

const dt = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" });
const d = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" });
export const dateTime = (s?: string | null) => (s ? dt.format(new Date(s)) : "—");
export const dateOnly = (s?: string | null) => (s ? d.format(new Date(s)) : "—");

export function timeAgo(s?: string | null) {
  if (!s) return "—";
  const mins = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (mins < 1) return "الآن";
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const h = Math.round(mins / 60);
  if (h < 24) return h === 1 ? "منذ ساعة" : h === 2 ? "منذ ساعتين" : `منذ ${h} ساعات`;
  const days = Math.round(h / 24);
  return days === 1 ? "منذ يوم" : days === 2 ? "منذ يومين" : `منذ ${days} أيام`;
}

export type Freshness = "fresh" | "recent" | "stale";
export function freshnessOf(s: string): Freshness {
  const h = (Date.now() - new Date(s).getTime()) / 3600e3;
  return h <= 24 ? "fresh" : h <= 24 * 7 ? "recent" : "stale";
}

/** Egyptian mobile: accepts 01xxxxxxxxx, 1xxxxxxxxx, +201xxxxxxxxx, 00201xxxxxxxxx → +201xxxxxxxxx */
export function normalizeEgPhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, "").replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
  let n = digits.replace(/^\+/, "").replace(/^00/, "");
  if (n.startsWith("20")) n = n.slice(2);
  if (n.startsWith("0")) n = n.slice(1);
  if (!/^1[0125]\d{8}$/.test(n)) return null;
  return `+20${n}`;
}

export function productLabel(p: { strength?: string | null; dosage_form?: string | null; pack_size?: string | null }) {
  return [p.strength, p.dosage_form, p.pack_size].filter((x) => x && x !== "—").join(" · ");
}

/** Arabic error text from a Supabase / Postgres error. Our DB functions raise Arabic messages. */
export function errText(e: unknown): string {
  const m = (e as { message?: string })?.message || "";
  if (/[؀-ۿ]/.test(m)) return m;
  if (/JWT|session|not authenticated/i.test(m)) return "انتهت الجلسة، سجّل الدخول مرة أخرى";
  if (/duplicate key/i.test(m)) return "هذا العنصر موجود بالفعل";
  if (/violates row-level security|permission denied|not allowed/i.test(m)) return "غير مصرح لك بهذا الإجراء";
  if (/Failed to fetch|NetworkError/i.test(m)) return "تعذر الاتصال بالخادم، تحقق من الإنترنت";
  if (/check constraint/i.test(m)) return "بيانات غير صالحة، راجع الحقول";
  return m ? `حدث خطأ: ${m}` : "حدث خطأ غير متوقع";
}

export const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
/** Is a pharmacy open now (Cairo time)? working_hours: { sat: {open:"09:00", close:"24:00"} | null, ... } */
export function isOpenNow(hours: Record<string, { open: string; close: string } | null> | null | undefined, is24h?: boolean | null) {
  if (is24h) return true;
  if (!hours || Object.keys(hours).length === 0) return null; // unknown
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const wd = parts.find((p) => p.type === "weekday")!.value.toLowerCase().slice(0, 3);
  const hh = Number(parts.find((p) => p.type === "hour")!.value) % 24;
  const mm = Number(parts.find((p) => p.type === "minute")!.value);
  const now = hh * 60 + mm;
  const toMin = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + (m || 0);
  };
  const today = hours[wd];
  if (today) {
    const o = toMin(today.open), c = toMin(today.close);
    if (c > o ? now >= o && now < c : now >= o || now < c) return true;
  }
  // after-midnight spill from yesterday's shift
  const y = hours[DAY_KEYS[(DAY_KEYS.indexOf(wd as (typeof DAY_KEYS)[number]) + 6) % 7]];
  if (y) {
    const o = toMin(y.open), c = toMin(y.close);
    if (c < o && now < c) return true;
  }
  return false;
}

export const FRESHNESS_LABEL: Record<Freshness, string> = { fresh: "محدّث اليوم", recent: "محدّث هذا الأسبوع", stale: "تحديث قديم" };

/** Pilot login (phone + password, no SMS code): each customer phone maps to a fixed internal email
 *  that is never mailed (".invalid" is a reserved domain). +201012345678 -> p201012345678@phone.pharmalink.invalid */
export function phoneLoginEmail(normPhone: string): string {
  return `p${normPhone.replace(/\D/g, "")}@phone.pharmalink.invalid`;
}

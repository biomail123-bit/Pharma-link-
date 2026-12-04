// Browser end-to-end test of the customer journey against a running app + local Supabase with demo data.
// Run: set -a; . ./.env.local; set +a; APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome node tests/e2e/customer.e2e.mjs
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.SHOTS ?? "/tmp/pl-shots";
fs.mkdirSync(OUT, { recursive: true });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const step = (s) => console.log("•", s);

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ar-EG", timezoneId: "Africa/Cairo" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && console.log("console error:", m.text()));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });

try {
step("home");
await page.goto(APP + "/");
await page.getByRole("heading", { name: "دوّر على دوائك في صيدليات منطقتك" }).waitFor();
await page.getByText("فيتامينات ومكملات").waitFor();
await shot("01-home");

step("pick area");
await page.getByRole("button", { name: /اختر منطقتك/ }).click();
await page.getByRole("button", { name: /الحي السابع/ }).click();
await page.getByText("الحي السابع، مدينة نصر").first().waitFor();

step("search");
await page.getByLabel("ابحث عن دواء").fill("بنادول");
await page.getByRole("button", { name: "بحث" }).click();
await page.waitForURL(/\/search\?q=/);
await page.getByText(/متوفر في \d+ صيدلية/).first().waitFor();
await shot("02-search");

step("compare");
await page.locator('a[href^="/product/"]').first().click();
await page.getByRole("heading", { name: "قارن الصيدليات" }).waitFor();
await page.getByRole("button", { name: "أضف للسلة" }).first().waitFor();
const cards = await page.getByRole("button", { name: "أضف للسلة" }).count();
assert.ok(cards >= 1, "at least one pharmacy offer");
await page.getByRole("button", { name: "الأحدث تحديثًا" }).click();
await shot("03-compare");

step("add to cart");
await page.getByRole("button", { name: "أضف للسلة" }).first().click();
await page.getByRole("button", { name: /تمت الإضافة/ }).click();
await page.waitForURL(/\/cart/);
await page.getByRole("button", { name: "متابعة الطلب" }).click();

step("login with OTP");
await page.waitForURL(/\/login/);
await page.getByLabel("رقم الموبايل").fill("01000000001");
await page.getByRole("checkbox").check();
await page.getByRole("button", { name: "إرسال الكود" }).click();
await page.getByLabel("كود التأكيد").fill("123456");
await page.getByRole("button", { name: "تأكيد" }).click();
await page.waitForURL(/\/checkout/, { timeout: 15000 });

step("checkout");
await page.getByRole("heading", { name: "طريقة الدفع" }).waitFor();
await page.getByText("كاش عند الاستلام").click();
await shot("04-checkout");
await page.getByRole("button", { name: "إرسال الطلب للصيدلية" }).click();
await page.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 15000 });
const orderId = page.url().split("/orders/")[1];
await page.getByText("في انتظار تأكيد الصيدلية للتوفر والسعر").waitFor();
await shot("05-order-pending");

step("pharmacy accepts (via API as the pharmacy staff)");
const ph = createClient(url, anon, { auth: { persistSession: false } });
const { data: o } = await createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }).from("orders").select("pharmacy_id, pharmacies(name_ar)").eq("id", orderId).single();
const owner = [["الشفاء", "shefa"], ["النور", "noor"], ["الرحمة", "rahma"]].find(([n]) => o.pharmacies.name_ar.includes(n))?.[1];
assert.ok(owner, "known demo pharmacy");
const { error: le } = await ph.auth.signInWithPassword({ email: `${owner}@demo.pharmalink.test`, password: "Demo#2026" });
assert.ifError(le);
const { data: items } = await ph.from("order_items").select("id, unit_price_estimated").eq("order_id", orderId);
const { error: ae } = await ph.rpc("set_order_status", { p_order: orderId, p_status: "accepted", p_items: items.map((i) => ({ id: i.id, is_available: true, unit_price: Number(i.unit_price_estimated) })) });
assert.ifError(ae);

step("customer sees acceptance live (realtime, no reload)");
await page.getByText("تم القبول").first().waitFor({ timeout: 30000 });
await page.getByText("الإجمالي النهائي").waitFor();
await shot("06-order-accepted");

step("customer cancels with reason");
await page.getByRole("button", { name: "إلغاء الطلب" }).click();
await page.getByLabel("سبب الإلغاء").selectOption("طلبت بالخطأ");
await page.getByRole("button", { name: "تأكيد الإلغاء" }).click();
await page.getByText(/تم الإلغاء بواسطتك: طلبت بالخطأ/).waitFor({ timeout: 10000 });
await shot("07-order-cancelled");

step("offers tab + notifications");
await page.goto(APP + "/offers");
await page.getByRole("heading", { name: "العروض" }).waitFor();
await page.getByText("إعلان ممول").first().waitFor();
await shot("08-offers");
await page.goto(APP + "/notifications");
await page.getByText(/طلب PL-/).first().waitFor();

} catch (e) {
  await shot("99-failure");
  console.log(await page.locator("body").innerText().catch(() => ""));
  await browser.close();
  throw e;
}
assert.deepEqual(errors, [], "no uncaught page errors");
await browser.close();
console.log("PASS customer e2e; screenshots in", OUT);

// Browser end-to-end test of the pharmacy dashboard against a running app + local Supabase with demo data.
// Run: set -a; . ./.env.local; set +a; APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome node tests/e2e/pharmacy.e2e.mjs
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.SHOTS ?? "/tmp/pl-shots";
fs.mkdirSync(OUT, { recursive: true });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const step = (s) => console.log("•", s);
const svc = createClient(url, service, { auth: { persistSession: false } });

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ar-EG", timezoneId: "Africa/Cairo" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });

try {
  step("pharmacy login");
  await page.goto(APP + "/pharmacy");
  await page.waitForURL(/\/pharmacy\/login/);
  await page.getByLabel("البريد الإلكتروني").fill("shefa@demo.pharmalink.test");
  await page.getByLabel("كلمة المرور").fill("Demo#2026");
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL(APP + "/pharmacy");
  await page.getByText("المبيعات آخر 14 يوم").waitFor();
  await shot("p01-dashboard");

  step("customer places an order (API) and it appears live");
  await page.goto(APP + "/pharmacy/orders");
  await page.getByRole("heading", { name: "الطلبات" }).waitFor();
  const cust = createClient(url, anon, { auth: { persistSession: false } });
  await cust.auth.signInWithOtp({ phone: "+201000000002" });
  const { error: ve } = await cust.auth.verifyOtp({ phone: "+201000000002", token: "123456", type: "sms" });
  assert.ifError(ve);
  const { data: me } = await cust.auth.getUser();
  await svc.from("profiles").update({ full_name: "عميل اختبار تجريبي" }).eq("id", me.user.id);
  const { data: phx } = await svc.from("pharmacies").select("id").ilike("name_ar", "%الشفاء%").single();
  const { data: inv } = await svc.from("pharmacy_inventory").select("product_id").eq("pharmacy_id", phx.id).eq("is_available", true).limit(2);
  const { data: orderId, error: pe } = await cust.rpc("place_order", { p_pharmacy: phx.id, p_fulfillment: "pickup", p_items: inv.map((i) => ({ product_id: i.product_id, quantity: 1 })), p_payment: "instapay" });
  assert.ifError(pe);
  const { data: ord } = await svc.from("orders").select("order_number").eq("id", orderId).single();
  await page.getByRole("link", { name: ord.order_number }).waitFor({ timeout: 15000 });
  await shot("p02-orders");

  step("open order, mark one item unavailable, accept");
  await page.getByRole("link", { name: ord.order_number }).click();
  await page.getByText("راجع كل منتج وأكد التوفر والسعر").waitFor();
  await page.getByRole("button", { name: "متوفر", exact: true }).nth(1).click();
  await shot("p03-order-review");
  await page.getByRole("button", { name: "قبول الطلب وتأكيد الأسعار" }).click();
  await page.getByRole("button", { name: "بدء التجهيز" }).click();
  await page.getByRole("button", { name: "جاهز للاستلام" }).click();

  step("customer reports transfer, pharmacy confirms payment, delivers");
  const { error: re } = await cust.rpc("report_payment", { p_order: orderId, p_reference: "TX-123" });
  assert.ifError(re);
  await page.getByText("TX-123", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "تم استلام المبلغ" }).click();
  await page.getByRole("button", { name: "تم استلام المبلغ" }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "تم التسليم للعميل" }).click();
  await page.getByRole("button", { name: "تم التسليم للعميل" }).waitFor({ state: "detached" });
  const { data: done } = await svc.from("orders").select("status, payment_status, total_confirmed").eq("id", orderId).single();
  assert.equal(done.status, "delivered");
  assert.equal(done.payment_status, "received");
  await shot("p04-order-done");

  step("inventory: change price and save");
  await page.goto(APP + "/pharmacy/inventory");
  await page.getByRole("heading", { name: "المخزون والأسعار" }).waitFor();
  const price = page.getByLabel("السعر").first();
  await price.fill("77");
  await page.getByRole("button", { name: "حفظ", exact: true }).first().click();
  await page.getByRole("button", { name: "تأكيد", exact: true }).first().waitFor();
  const { count } = await svc.from("inventory_updates").select("id", { count: "exact", head: true }).eq("pharmacy_id", phx.id).eq("price", 77);
  assert.ok(count >= 1, "price change logged");
  await shot("p05-inventory");

  step("settings + reports + staff pages load");
  await page.goto(APP + "/pharmacy/settings");
  await page.getByRole("heading", { name: "طرق الدفع" }).waitFor();
  await page.getByRole("button", { name: "حفظ التغييرات" }).click();
  await page.getByText("تم حفظ الإعدادات").waitFor();
  await shot("p06-settings");
  await page.goto(APP + "/pharmacy/reports");
  await page.getByText("إجمالي الطلبات").waitFor();
  await shot("p07-reports");
  await page.goto(APP + "/pharmacy/staff");
  await page.getByRole("heading", { name: "الموظفين" }).waitFor();
  await page.getByRole("button", { name: "+ إضافة موظف" }).click();
  const email = `e2e.staff.${Date.now()}@demo.pharmalink.test`;
  await page.getByLabel("الاسم").fill("موظف اختبار");
  await page.getByLabel("البريد (للدخول)").fill(email);
  await page.getByLabel(/كلمة مرور مبدئية/).fill("Staff#2026x");
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();
  await page.getByText(email).waitFor({ timeout: 15000 });
} catch (e) {
  await shot("p99-failure");
  console.log((await page.locator("body").innerText().catch(() => "")).slice(0, 1500));
  await browser.close();
  throw e;
}
assert.deepEqual(errors, [], "no uncaught page errors");
await browser.close();
console.log("PASS pharmacy e2e; screenshots in", OUT);

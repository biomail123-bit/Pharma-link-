// Browser end-to-end test: "request from the nearest available pharmacy".
// Customer sends a request -> pharmacy (Shefa) confirms availability and price in its dashboard ->
// customer sees the pharmacy name and total and approves -> accepted order at that pharmacy.
// Run: set -a; . ./.env.local; set +a; APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome node tests/e2e/nearby.e2e.mjs
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.SHOTS ?? "/tmp/pl-shots";
fs.mkdirSync(OUT, { recursive: true });
const step = (s) => console.log("•", s);
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
await admin.from("order_requests").update({ status: "cancelled" }).in("status", ["open", "offered"]);

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const errors = [];
const mkPage = async (vp) => {
  const ctx = await browser.newContext({ viewport: vp, locale: "ar-EG", timezoneId: "Africa/Cairo" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
};
const cust = await mkPage({ width: 390, height: 844 });
const pharm = await mkPage({ width: 1280, height: 900 });

try {
  step("customer: product -> request from nearest pharmacy");
  await cust.goto(APP + "/search?q=بنادول");
  await cust.locator('a[href^="/product/"]').first().click();
  await cust.getByRole("button", { name: "اطلبه من أقرب صيدلية متاحة" }).click();
  await cust.waitForURL(/\/cart/);
  await cust.getByText("أقرب صيدلية متاحة").first().waitFor();
  await cust.getByRole("button", { name: "اطلب من أقرب صيدلية متاحة" }).click();

  step("customer: login");
  await cust.waitForURL(/\/login/);
  await cust.getByLabel("رقم الموبايل").fill("01000000001");
  await cust.getByRole("checkbox").check();
  await cust.getByRole("button", { name: "إرسال الكود" }).click();
  await cust.getByLabel("كود التأكيد").fill("123456");
  await cust.getByRole("button", { name: "تأكيد" }).click();
  await cust.waitForURL(/\/request$/, { timeout: 15000 });

  step("customer: send request (delivery, cash)");
  await cust.getByText("إزاي بيشتغل؟").waitFor();
  await cust.screenshot({ path: `${OUT}/n01-request-form.png`, fullPage: true });
  await cust.getByRole("button", { name: "ابعت للصيدليات القريبة" }).click();
  await cust.waitForURL(/\/requests\/[0-9a-f-]{36}/, { timeout: 15000 });
  await cust.getByText("بندوّر لك على صيدلية").waitFor();
  await cust.screenshot({ path: `${OUT}/n02-searching.png`, fullPage: true });

  step("pharmacy: sees it in «طلبات قريبة» and confirms");
  await pharm.goto(APP + "/pharmacy/login");
  await pharm.getByLabel("البريد الإلكتروني").fill("shefa@demo.pharmalink.test");
  await pharm.getByLabel("كلمة المرور").fill("Demo#2026");
  await pharm.getByRole("button", { name: "دخول" }).click();
  await pharm.waitForURL(APP + "/pharmacy");
  await pharm.goto(APP + "/pharmacy/requests");
  await pharm.getByRole("button", { name: "تأكيد التوفر والسعر" }).first().waitFor();
  assert.equal(await pharm.getByText("01000000001").count(), 0, "no customer phone before approval");
  await pharm.screenshot({ path: `${OUT}/n03-pharmacy-nearby.png`, fullPage: true });
  await pharm.getByRole("button", { name: "تأكيد التوفر والسعر" }).first().click();
  await pharm.getByText("في انتظار موافقة العميل").waitFor();

  step("customer: sees pharmacy + total, approves");
  await cust.getByText("صيدلية قبلت طلبك").first().waitFor({ timeout: 35000 });
  await cust.getByText(/صيدلية الشفاء/).first().waitFor();
  await cust.screenshot({ path: `${OUT}/n04-offer.png`, fullPage: true });
  await cust.getByRole("button", { name: "موافق، أكّد الطلب" }).click();
  await cust.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 15000 });
  const orderId = cust.url().split("/orders/")[1];
  await cust.getByText("تم القبول").first().waitFor();
  await cust.screenshot({ path: `${OUT}/n05-order-accepted.png`, fullPage: true });

  step("pharmacy: order is in its orders, accepted, with customer details");
  await pharm.goto(APP + `/pharmacy/orders/${orderId}`);
  await pharm.getByText(/01000000001|1000000001/).first().waitFor();
  const { data: o } = await admin.from("orders").select("status, request_id").eq("id", orderId).single();
  assert.equal(o.status, "accepted");
  assert.ok(o.request_id);
  step("customer: order again from a past delivered order");
  await cust.goto(APP + "/");
  await cust.getByRole("heading", { name: /اطلب تاني بضغطة/ }).waitFor();
  await cust.screenshot({ path: `${OUT}/n06-home-new-look.png`, fullPage: true });
  await cust.getByRole("button", { name: /اطلب تاني/ }).first().click();
  await cust.waitForURL(/\/cart/);
  await cust.getByRole("button", { name: "زيادة" }).first().waitFor();
  await cust.screenshot({ path: `${OUT}/n07-reorder-cart.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("PASS nearby e2e");
} catch (e) {
  await cust.screenshot({ path: `${OUT}/n-fail-cust.png`, fullPage: true }).catch(() => {});
  await pharm.screenshot({ path: `${OUT}/n-fail-pharm.png`, fullPage: true }).catch(() => {});
  console.error("FAIL", e.message, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}

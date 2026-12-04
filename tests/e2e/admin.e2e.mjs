// Browser end-to-end test of the admin dashboard against a running app + local Supabase with demo data.
// Run: set -a; . ./.env.local; set +a; APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome node tests/e2e/admin.e2e.mjs
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.SHOTS ?? "/tmp/pl-shots";
fs.mkdirSync(OUT, { recursive: true });
const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const step = (s) => console.log("•", s);
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ar-EG", timezoneId: "Africa/Cairo" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });

try {
  step("non-admin is refused");
  await page.goto(APP + "/admin/login");
  await page.getByLabel("البريد الإلكتروني").fill("shefa@demo.pharmalink.test");
  await page.getByLabel("كلمة المرور").fill("Demo#2026");
  await page.getByRole("button", { name: "دخول" }).click();
  await page.getByText("هذا الحساب ليس له صلاحية إدارة المنصة").waitFor();

  step("admin login + dashboard");
  await page.getByLabel("البريد الإلكتروني").fill("admin@demo.pharmalink.test");
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL(APP + "/admin");
  await page.getByText("نشاط الصيدليات").waitFor();
  await shot("a01-dashboard");

  step("approve pending pharmacy → trial starts");
  await page.goto(APP + "/admin/pharmacies");
  await page.getByRole("button", { name: "بانتظار المراجعة" }).click();
  await page.getByRole("link", { name: /السلام/ }).click();
  await page.getByRole("button", { name: "اعتماد وتفعيل" }).click();
  await page.getByRole("button", { name: "إيقاف" }).waitFor();
  const { data: salam } = await svc.from("pharmacies").select("id, status").ilike("name_ar", "%السلام%").single();
  assert.equal(salam.status, "active");
  const { data: sub } = await svc.from("pharmacy_subscriptions").select("status").eq("pharmacy_id", salam.id).single();
  assert.equal(sub.status, "trial");
  await shot("a02-pharmacy");

  step("suspend requires a reason");
  await page.getByRole("button", { name: "إيقاف" }).click();
  await page.getByText("يجب ذكر السبب").waitFor();

  step("subscriptions: record a payment");
  await page.goto(APP + "/admin/subscriptions");
  await page.getByRole("button", { name: "تسجيل دفعة" }).first().waitFor();
  await page.getByRole("button", { name: "تسجيل دفعة" }).first().click();
  await page.getByLabel("المرجع").fill("IP-998");
  await page.getByRole("button", { name: "تسجيل", exact: true }).click();
  await page.getByText(/تم تسجيل الدفعة/).waitFor();
  await shot("a03-subs");

  step("other pages load");
  for (const [path, text] of [["/admin/orders", "مراقبة الطلبات"], ["/admin/customers", "العملاء"], ["/admin/complaints", "الشكاوى"], ["/admin/catalog", "الكتالوج"], ["/admin/promotions", "العروض والإعلانات"], ["/admin/analytics", "أنشط الصيدليات"], ["/admin/areas", "المناطق"], ["/admin/audit", "سجل التدقيق"]]) {
    await page.goto(APP + path);
    await page.getByText(text).first().waitFor();
  }
  await page.goto(APP + "/admin/audit");
  await page.getByRole("cell", { name: "pharmacy_subscriptions" }).first().waitFor();
  await shot("a04-audit");
} catch (e) {
  await shot("a99-failure");
  console.log((await page.locator("body").innerText().catch(() => "")).slice(0, 1500));
  await browser.close();
  throw e;
}
assert.deepEqual(errors, [], "no uncaught page errors");
await browser.close();
console.log("PASS admin e2e; screenshots in", OUT);

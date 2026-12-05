// Browser test: pharmacy dashboard (dark green, sales chart, latest orders, stock alerts) and stock upload from Excel/CSV.
// Run: set -a; . ./.env.local; set +a; APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome node tests/e2e/stock.e2e.mjs
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.SHOTS ?? "/tmp/pl-shots";
fs.mkdirSync(OUT, { recursive: true });
const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const step = (s) => console.log("•", s);
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const errors = [];

async function login(email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ar-EG", timezoneId: "Africa/Cairo" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(APP + "/pharmacy/login");
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.getByLabel("كلمة المرور").fill("Demo#2026");
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL(APP + "/pharmacy");
  return page;
}

let page;
try {
  step("dashboard: big cards, sales chart, alerts, latest orders");
  page = await login("shefa@demo.pharmalink.test");
  await page.getByText("المبيعات آخر 14 يوم").waitFor();
  await page.getByRole("heading", { name: "المبيعات آخر 14 يوم" }).waitFor();
  assert.equal(await page.getByRole("button", { name: /ج\.م.*طلب/ }).count(), 14, "14 bars");
  await page.getByText(/صنف قرّب يخلص/).first().waitFor();
  await page.getByText(/صنف صلاحيته قريبة/).first().waitFor();
  await page.getByRole("heading", { name: "آخر الطلبات" }).waitFor();
  assert.ok((await page.locator("table tbody tr").count()) > 0, "latest orders rows");
  await page.getByRole("button", { name: /ج\.م.*طلب/ }).last().hover();
  await page.screenshot({ path: `${OUT}/s01-dashboard.png`, fullPage: true });

  step("inventory shows expiry and low-stock filters");
  await page.goto(APP + "/pharmacy/inventory");
  await page.getByRole("button", { name: /قرّب يخلص \(2\)/ }).click();
  assert.equal(await page.locator("table tbody tr").count(), 2);
  await page.getByRole("button", { name: /صلاحية قريبة \(2\)/ }).click();
  assert.equal(await page.locator("table tbody tr").count(), 2);
  await page.screenshot({ path: `${OUT}/s02-inventory-alerts.png`, fullPage: true });
  await page.context().close();

  step("upload an Excel file (Noor)");
  page = await login("noor@demo.pharmalink.test");
  const { data: noor } = await svc.from("pharmacies").select("id").ilike("name_ar", "%النور%").single();
  await page.goto(APP + "/pharmacy/inventory");
  await page.getByRole("button", { name: /رفع ملف إكسل/ }).click();
  await page.getByLabel("ملف المخزون").setInputFiles(path.resolve("tests/fixtures/stock-upload.xlsx"));
  await page.getByText(/لقينا 3 صنف/).waitFor();
  await page.getByText(/سطر 6: رقم مكتوب غلط/).waitFor();
  await page.screenshot({ path: `${OUT}/s03-upload-preview.png`, fullPage: true });
  await page.getByLabel(/تتضاف كأصناف جديدة/).uncheck();
  await page.getByRole("button", { name: "رفع 3 صنف" }).click();
  await page.getByText(/تم: 1 صنف جديد، و1 صنف اتحدّث/).waitFor();
  await page.getByText(/1 صنف مش لاقيينه في الكتالوج/).waitFor();
  await page.screenshot({ path: `${OUT}/s04-upload-result.png`, fullPage: true });
  const { data: inv } = await svc.from("pharmacy_inventory").select("price, quantity, expiry_date, low_stock_at, products!inner(barcode)").eq("pharmacy_id", noor.id).in("products.barcode", ["6221000000011", "6221000000091"]);
  const by = Object.fromEntries(inv.map((r) => [r.products.barcode, r]));
  assert.equal(Number(by["6221000000011"].price), 40);
  assert.equal(by["6221000000011"].quantity, 7);
  assert.equal(by["6221000000011"].expiry_date, "2027-01-31");
  assert.equal(by["6221000000011"].low_stock_at, 3);
  assert.equal(by["6221000000091"].expiry_date, "2027-06-30");

  step("CSV with 'this file is all my stock' hides the rest");
  const csv = "﻿الباركود,اسم الصنف,السعر,الكمية\n6221000000012,بنادول إكسترا,55,10\n";
  await page.getByLabel("ملف المخزون").setInputFiles({ name: "stock.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByText(/لقينا 1 صنف/).waitFor();
  await page.getByLabel(/الملف ده هو كل المخزون/).check();
  await page.getByRole("button", { name: "رفع 1 صنف" }).click();
  await page.getByText(/صنف اتعلّم غير متوفر/).waitFor();
  const { count } = await svc.from("pharmacy_inventory").select("id", { count: "exact", head: true }).eq("pharmacy_id", noor.id).eq("is_available", true);
  assert.equal(count, 1);

  step("unknown items can be added to the catalog as pending");
  const csv2 = "\uFEFFالإسم,الوحدة,س.بيع,الرصيد\nصنف جديد تجريبي 10 مجم,علبة,33,0.5\n";
  await page.getByLabel("ملف المخزون").setInputFiles({ name: "new.csv", mimeType: "text/csv", buffer: Buffer.from(csv2) });
  await page.getByText(/لقينا 1 صنف/).waitFor();
  await page.getByLabel(/الملف ده هو كل المخزون/).uncheck();
  await page.getByLabel(/تتضاف كأصناف جديدة/).check();
  await page.getByRole("button", { name: "رفع 1 صنف" }).click();
  await page.getByText(/اتضاف ومستني مراجعة الإدارة/).waitFor();
  const { data: np } = await svc.from("products").select("status, pack_size, pharmacy_inventory(quantity, is_available)").eq("name_ar", "صنف جديد تجريبي 10 مجم").single();
  assert.equal(np.status, "pending");
  assert.equal(np.pack_size, "علبة");
  assert.equal(np.pharmacy_inventory[0].quantity, 1);

  step("template downloads");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /تحميل القالب/ }).click()]);
  assert.match(dl.suggestedFilename(), /template\.csv$/);
  assert.deepEqual(errors, []);
  console.log("PASS stock e2e");
} catch (e) {
  await page?.screenshot({ path: `${OUT}/s-fail.png`, fullPage: true });
  console.error("FAIL", e.message, errors);
  process.exitCode = 1;
} finally { await browser.close(); }

// Browser test: favorite pharmacies + each pharmacy's own page.
// Run: APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome node tests/e2e/favorites.e2e.mjs
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.SHOTS ?? "/tmp/pl-shots";
const step = (s) => console.log("•", s);
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ar-EG" })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  step("pharmacies list from the home quick tile");
  await page.goto(APP + "/");
  await page.getByRole("link", { name: /الصيدليات القريبة/ }).click();
  await page.waitForURL(/\/pharmacies$/);
  const heart = page.getByRole("button", { name: /أضف صيدلية الشفاء.* للمفضلة/ });
  await heart.first().waitFor();
  await page.screenshot({ path: `${OUT}/f01-pharmacies.png` });

  step("guest heart asks to log in, then comes back");
  await heart.first().click();
  await page.waitForURL(/\/login\?next=%2Fpharmacies/);
  await page.getByLabel("رقم الموبايل").fill("01000000001");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "إرسال الكود" }).click();
  await page.getByLabel("كود التأكيد").fill("123456");
  await page.getByRole("button", { name: "تأكيد" }).click();
  await page.waitForURL(/\/pharmacies$/, { timeout: 15000 });

  step("save a favorite, it stays after reload");
  await page.getByRole("button", { name: /أضف صيدلية الشفاء.* للمفضلة/ }).first().click();
  await page.getByRole("heading", { name: /صيدلياتي المفضلة/ }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: /شيل صيدلية الشفاء.* من المفضلة/ }).first().waitFor();

  step("home shows the favorite strip");
  await page.goto(APP + "/");
  const strip = page.locator("section", { has: page.getByRole("heading", { name: /صيدلياتي المفضلة/ }) });
  await strip.getByText(/صيدلية الشفاء/).first().waitFor();
  await page.screenshot({ path: `${OUT}/f02-home-favs.png`, fullPage: true });

  step("pharmacy page: info, products with price and availability, search");
  await strip.getByRole("link").filter({ hasText: /صيدلية الشفاء/ }).first().click();
  await page.waitForURL(/\/pharmacies\/[0-9a-f-]{36}/);
  await page.getByRole("heading", { name: /أصناف الصيدلية/ }).waitFor();
  await page.getByText("اطلب من الصيدلية دي").waitFor();
  const plus = page.getByRole("button", { name: /^أضف .* للسلة$/ });
  await plus.first().waitFor();
  await page.screenshot({ path: `${OUT}/f03-store.png`, fullPage: true });
  await page.getByLabel("ابحث في الصيدلية").fill("بنادول");
  await page.waitForTimeout(800);
  const names = await page.locator("a[href^='/product/'] p.font-semibold").allTextContents();
  assert.ok(names.length > 0 && names.every((n) => n.includes("بنادول")), "search inside pharmacy: " + names.join("|"));

  step("+ adds from this pharmacy and offers checkout");
  await plus.first().click();
  await page.getByRole("button", { name: /كمّل الطلب من صيدلية الشفاء/ }).waitFor();
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("pl.cart.v1")));
  assert.match(cart.pharmacyName, /الشفاء/);
  await page.getByRole("button", { name: /كمّل الطلب/ }).click();
  await page.waitForURL(/\/cart/);
  await page.getByRole("button", { name: "تفريغ" }).click();

  step("account lists the favorite; remove it");
  await page.goto(APP + "/account");
  const acc = page.locator("section", { has: page.getByRole("heading", { name: /صيدلياتي المفضلة/ }) });
  await acc.getByText(/صيدلية الشفاء/).first().waitFor();
  await acc.getByRole("button", { name: /شيل صيدلية الشفاء/ }).click();
  await acc.getByText(/لسه ما حفظتش/).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS favorites e2e");
} catch (e) {
  await page.screenshot({ path: `${OUT}/f-fail.png`, fullPage: true });
  console.error("FAIL", e.message, errors);
  process.exitCode = 1;
} finally { await browser.close(); }

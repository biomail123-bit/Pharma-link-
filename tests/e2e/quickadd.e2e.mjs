// Browser test: "+" quick add next to products (search results and offer cards).
// Run: set -a; . ./.env.local; set +a; APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome node tests/e2e/quickadd.e2e.mjs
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
  step("search shows + next to available products");
  await page.goto(APP + "/search?q=بنادول");
  const plus = page.getByRole("button", { name: /^أضف .* للسلة$/ });
  await plus.first().waitFor();
  assert.ok((await plus.count()) >= 2);
  step("+ adds without leaving the list, becomes − 1 +");
  await plus.first().click();
  await page.getByRole("group", { name: /كمية/ }).first().waitFor();
  assert.match(page.url(), /\/search/);
  await page.getByRole("button", { name: "زيادة" }).first().click();
  await page.getByRole("group", { name: /كمية/ }).first().getByText("2").waitFor();
  await plus.first().click(); // second product
  await page.getByRole("link", { name: /السلة/ }).getByText("3").waitFor();
  await page.screenshot({ path: `${OUT}/q01-search-plus.png` });
  step("cart goes to nearest pharmacy");
  await page.getByRole("link", { name: /السلة/ }).click();
  await page.getByText("أقرب صيدلية متاحة").first().waitFor();
  await page.getByRole("button", { name: "تفريغ" }).click();
  step("offer card + adds from that pharmacy");
  await page.goto(APP + "/offers");
  const op = page.getByRole("button", { name: /^أضف .* للسلة$/ });
  await op.first().waitFor();
  await op.first().click();
  await page.getByRole("group", { name: /كمية/ }).first().waitFor();
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("pl.cart.v1")));
  assert.ok(cart.pharmacyId, "offer adds from its pharmacy");
  await page.screenshot({ path: `${OUT}/q02-offers-plus.png` });
  assert.deepEqual(errors, []);
  console.log("PASS quickadd e2e");
} catch (e) {
  await page.screenshot({ path: `${OUT}/q-fail.png`, fullPage: true });
  console.error("FAIL", e.message, errors);
  process.exitCode = 1;
} finally { await browser.close(); }

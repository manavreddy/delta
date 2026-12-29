import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173");
  await page.getByRole("button", { name: "See a demo" }).click();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  const helping = await page.getByRole("heading", { name: "What’s helping" }).locator("..").innerText();
  const hurting = await page.getByRole("heading", { name: "What’s hurting" }).locator("..").innerText();
  assert.match(helping, /cricket\s+2 of 4/);
  assert.doesNotMatch(helping, /chai|phone|applications/);
  assert.match(hurting, /chai\s+2 of 4/);
  assert.match(hurting, /phone\s+2 of 4/);
  assert.match(hurting, /applications\s+2 of 4/);
  assert.doesNotMatch(hurting, /cricket/);
  console.log(helping);
  console.log(hurting);
} finally {
  await browser.close();
}

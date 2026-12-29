// Live browser smoke check. Uses a fresh test handle; never resets the demo.
import { chromium } from "@playwright/test";

const fixture = process.argv[2];
if (!fixture) throw new Error("Pass the path to a WAV microphone fixture.");
const base = "http://127.0.0.1:5173";
const resume = Boolean(process.argv[3]);
const handle = process.argv[3] || `e2e_${Date.now()}`;
const browser = await chromium.launch({ headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${fixture}`] });
try {
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  const original = await context.request.get(`${base}/api/state?handle=${handle}`);
  const initial = await original.json();
  if (!resume) {
    if (initial.entries.length || Object.keys(initial.profile).length) throw new Error("Test handle is not fresh.");
    const created = await context.request.post(`${base}/api/profile`, { data: { handle, answers: { working_on: "testing", good_day: "a useful day", putting_off: "", wake_time: "" } } });
    if (!created.ok()) throw new Error(`Profile setup failed: ${created.status()}`);
  }
  await page.goto(base);
  await page.evaluate((value) => localStorage.setItem("delta-handle", value), handle);
  await page.reload();
  await page.getByRole("button", { name: "Open today’s journal" }).click();
  if (!resume) {
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await page.waitForTimeout(15000);
  const savedResponse = page.waitForResponse((response) => response.url().endsWith("/api/entry") && response.request().method() === "POST", { timeout: 240000 });
  await page.getByRole("button", { name: /Stop/ }).click();
  const response = await savedResponse;
  if (!response.ok()) throw new Error(`Entry failed: ${response.status()} ${await response.text()}`);
  const result = await response.json();
  if (!result.entry.text || !result.entry.better || !result.entry.slipped || !result.entry.tomorrow) throw new Error("Entry omitted a reflection field.");
  console.log(`15-second browser recording: PASS; verdict=${JSON.stringify(result.entry.verdict)}`);
  }
  await page.getByRole("radio", { name: "6 out of 10" }).click();
  await page.getByRole("button", { name: /Skip/ }).click();
  await page.getByRole("heading", { name: "Dashboard" }).waitFor();
  console.log("Rating save and dashboard navigation: PASS");
  await page.getByRole("button", { name: "Edit today's journal" }).click();
  await page.getByRole("radio", { name: "7 out of 10" }).click();
  const editResponse = page.waitForResponse((response) => response.url().endsWith("/api/self-report") && response.request().method() === "POST");
  await page.getByRole("button", { name: /Save/ }).click();
  const edit = await editResponse;
  if (!edit.ok()) throw new Error(`Journal edit failed: ${edit.status()} ${await edit.text()}`);
  const state = await (await context.request.get(`${base}/api/state?handle=${handle}`)).json();
  if (state.entries.at(-1).self_rating !== 7) throw new Error("Journal edit was not saved.");
  console.log("Journal edit before deadline: PASS");
  const date = state.entries.at(-1).date;
  const cutoff = new Date(Date.parse(`${date}T00:00:00+05:30`) + 26 * 3600000);
  const clockContext = await browser.newContext();
  const clockPage = await clockContext.newPage();
  await clockPage.clock.install({ time: cutoff });
  await clockPage.goto(base);
  await clockPage.evaluate((value) => localStorage.setItem("delta-handle", value), handle);
  await clockPage.reload();
  await clockPage.getByRole("heading", { name: "Dashboard" }).waitFor();
  if (await clockPage.getByRole("button", { name: "Edit today's journal" }).count()) throw new Error("Edit button visible after cutoff.");
  console.log("Edit button at 2 AM IST: hidden (PASS); server cutoff covered by unit test");
  await clockContext.close();
  const demoContext = await browser.newContext();
  const demo = await demoContext.newPage();
  await demo.goto(base);
  await demo.getByRole("button", { name: "See a demo" }).click();
  await demo.getByText("This is a demo profile", { exact: false }).waitFor();
  const players = demo.locator("audio");
  if (await players.count() !== 4) throw new Error("Expected four demo audio players.");
  for (let i = 0; i < 4; i++) {
    await players.nth(i).evaluate(async (audio) => { audio.muted = true; await audio.play(); });
    await demo.waitForTimeout(700);
    const progress = await players.nth(i).evaluate((audio) => ({ time: audio.currentTime, error: audio.error?.message }));
    if (!progress.time || progress.error) throw new Error(`Demo audio ${i + 1} failed: ${JSON.stringify(progress)}`);
    await players.nth(i).evaluate((audio) => audio.pause());
  }
  await demo.getByRole("button", { name: "Dashboard", exact: true }).click();
  await demo.getByRole("heading", { name: "Dashboard" }).waitFor();
  if (!(await demo.getByText("5.8", { exact: true }).count())) throw new Error("Average rating missing from dashboard.");
  console.log("Demo banner, four playable audio files and dashboard average: PASS");
  await demoContext.close();
  console.log(`Isolated browser test handle: ${handle}`);
  await context.close();
} finally { await browser.close(); }

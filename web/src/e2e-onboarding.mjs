import { chromium } from "@playwright/test";

const fixture = process.argv[2];
if (!fixture) throw new Error("Pass a WAV microphone fixture.");
const base = "http://127.0.0.1:5173";
const browser = await chromium.launch({ headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${fixture}`] });
try {
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  await page.goto(base);
  async function speak(label) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.waitForTimeout(2500);
    const response = page.waitForResponse((item) => item.url().endsWith("/api/transcribe-answer"), { timeout: 90000 });
    await page.getByRole("button", { name: "Stop recording" }).click();
    const result = await response;
    if (!result.ok()) throw new Error(`Transcription failed: ${result.status()} ${await result.text()}`);
    const payload = await result.json();
    if (payload.empty) throw new Error("Saaras returned an empty onboarding answer.");
    await page.getByRole("button", { name: label, exact: true }).waitFor();
    return payload.text;
  }
  await speak("Speak your handle");
  const proposed = (await page.locator("form p").last().innerText()).trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(proposed)) throw new Error(`Spoken test handle is invalid: ${proposed}`);
  const existing = await (await context.request.get(`${base}/api/state?handle=${encodeURIComponent(proposed)}`)).json();
  if (Object.keys(existing.profile).length || existing.entries.length) throw new Error(`Spoken test handle already exists: ${proposed}`);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  for (let index = 0; index < 4; index++) {
    await speak("Record answer");
    await page.getByRole("button", { name: index === 3 ? "Finish" : "Continue", exact: true }).click();
  }
  await page.getByRole("heading", { name: "Dashboard" }).waitFor();
  const saved = await (await context.request.get(`${base}/api/state?handle=${encodeURIComponent(proposed)}`)).json();
  if (Object.values(saved.profile).some((answer) => !answer)) throw new Error("A spoken profile answer was not saved.");
  console.log(`Spoken handle and all four profile answers: PASS; fresh test handle=${proposed}`);
  await context.close();
} finally { await browser.close(); }

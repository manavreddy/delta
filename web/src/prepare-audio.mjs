// Build temporary test fixtures only from the user's supplied recordings.
import { chromium } from "@playwright/test";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const sourcePaths = ["../arjun/day1.ogg", "../arjun/day2.ogg", "../arjun/day3.ogg", "../arjun/day4.ogg"];
const inputs = await Promise.all(sourcePaths.map(async (path) => (await readFile(resolve(path))).toString("base64")));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const result = await page.evaluate(async (encoded) => {
    const context = new AudioContext();
    const buffers = [];
    for (const base64 of encoded) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      buffers.push(await context.decodeAudioData(bytes.buffer));
    }
    const sampleRate = 16000;
    const duration = buffers.reduce((total, buffer) => total + buffer.duration, 0);
    const offline = new OfflineAudioContext(1, Math.ceil(duration * sampleRate), sampleRate);
    let offset = 0;
    for (const buffer of buffers) {
      const source = offline.createBufferSource(); source.buffer = buffer; source.connect(offline.destination); source.start(offset); offset += buffer.duration;
    }
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);
    const wav = new ArrayBuffer(44 + samples.length * 2), view = new DataView(wav);
    const write = (at, text) => [...text].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
    write(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); write(8, "WAVE"); write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, samples.length * 2, true);
    samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
    const bytes = new Uint8Array(wav); let binary = ""; for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { base64: btoa(binary), durations: buffers.map((b) => b.duration), duration };
  }, inputs);
  const directory = await mkdtemp(join(tmpdir(), "delta-e2e-"));
  const target = join(directory, "combined.wav");
  await writeFile(target, Buffer.from(result.base64, "base64"));
  console.log(JSON.stringify({ path: target, duration: result.duration, sourceDurations: result.durations }));
} finally { await browser.close(); }

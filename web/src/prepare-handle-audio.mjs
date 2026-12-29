import { chromium } from "@playwright/test";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const source = (await readFile(resolve("../test audio/day1.ogg"))).toString("base64");
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const result = await page.evaluate(async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const context = new AudioContext();
    const buffer = await context.decodeAudioData(bytes.buffer);
    const rate = 16000, seconds = 2.5;
    const offline = new OfflineAudioContext(1, rate * seconds, rate);
    const input = offline.createBufferSource(); input.buffer = buffer; input.connect(offline.destination); input.start();
    const samples = (await offline.startRendering()).getChannelData(0);
    const output = new ArrayBuffer(44 + samples.length * 2), view = new DataView(output);
    const word = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    word(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); word(8, "WAVE"); word(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); word(36, "data"); view.setUint32(40, samples.length * 2, true);
    samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
    const data = new Uint8Array(output); let binary = ""; for (let i = 0; i < data.length; i += 32768) binary += String.fromCharCode(...data.subarray(i, i + 32768));
    return btoa(binary);
  }, source);
  const directory = await mkdtemp(join(tmpdir(), "delta-voice-"));
  const path = join(directory, "handle.wav");
  await writeFile(path, Buffer.from(result, "base64"));
  console.log(path);
} finally { await browser.close(); }

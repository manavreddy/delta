import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("demo controls are present and typed entry is limited to empty transcription fallback", () => {
  const app = readFileSync(new URL("./App.jsx", import.meta.url), "utf8");
  assert.match(app, /See a demo/);
  assert.match(app, /This is a demo profile/);
  for (const file of ["App.jsx", "ProfileEditor.jsx", "Checkin.jsx", "SelfReport.jsx", "Goals.jsx"]) {
    const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /<textarea\b|<select\b|<input(?![^>]*type="checkbox")/);
  }
  const voice = readFileSync(new URL("./VoiceAnswer.jsx", import.meta.url), "utf8");
  assert.match(voice, /\{fallback &&[\s\S]*<textarea/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDashboard, techniquesFor } from "./dashboard.js";

test("phone and midnight rules fire once each, capped at two", () => {
  const entries = [{ slipped: "I scrolled on my phone", text: "I slept after midnight" }, { slipped: "Phone distracted me", text: "I went to bed after midnight" }, { slipped: "phone again", text: "No exercise" }];
  assert.deepEqual(techniquesFor(entries).map((rule) => rule.id), ["phone", "sleep"]);
});

test("missing gym or walk and focused work selects fixed fallbacks", () => {
  assert.deepEqual(techniquesFor([{ text: "I spent time with friends" }]).map((rule) => rule.id), ["walk", "focus"]);
  assert.deepEqual(techniquesFor([{ text: "I went to the gym and did focused work" }]), []);
  assert.deepEqual(techniquesFor([]), []);
});

test("statistics and grouped themes use stored entry and goal results", () => {
  const entries = [{ text: "gym gym", verdict: "better", self_rating: 8, goals: [{ committed: true, kept: true }], themes: [{ name: "gym", direction: "helping" }, { name: "gym", direction: "helping" }] }, { text: "gym and phone", verdict: "same", self_rating: 6, themes: [{ name: "gym", direction: "helping" }] }, { text: "phone", verdict: "worse", goal_reports: [{ goal: "gym", kept: false }], themes: [{ name: "gym", direction: "hurting" }] }];
  const dashboard = buildDashboard(entries);
  assert.deepEqual([dashboard.entriesLogged, dashboard.betterDays, dashboard.goalsKept, dashboard.averageRating], [3, 1, 1, 7]);
  assert.deepEqual(dashboard.helping.find((theme) => theme.name === "gym"), { name: "gym", count: 2, total: 3 });
  assert.equal(dashboard.hurting.some((theme) => theme.name === "gym"), false);
});

test("contextual chai and gym decisions are counted without duplicate themes", () => {
  const entries = [
    { text: "Went to the gym, drank five cups of chai.", themes: [{ name: "gym", direction: "helping" }, { name: "chai", direction: "hurting" }, { name: "applications", direction: "helping" }] },
    { text: "Gym helped; too much chai.", themes: [{ name: "gym", direction: "helping" }, { name: "chai", direction: "hurting" }, { name: "applications", direction: "hurting" }] },
    { text: "Applications got delayed.", themes: [{ name: "applications", direction: "hurting" }, { name: "applications", direction: "hurting" }] },
  ];
  const dashboard = buildDashboard(entries);
  assert.deepEqual(dashboard.helping.find((theme) => theme.name === "gym"), { name: "gym", count: 2, total: 3 });
  assert.deepEqual(dashboard.hurting.find((theme) => theme.name === "chai"), { name: "chai", count: 2, total: 3 });
  assert.deepEqual(dashboard.hurting.find((theme) => theme.name === "applications"), { name: "applications", count: 2, total: 3 });
  assert.equal(dashboard.helping.some((theme) => dashboard.hurting.some((other) => other.name === theme.name)), false);
});

test("model-named transcript themes merge synonyms and drop singletons", () => {
  const entries = [
    { text: "The rain made me happy, but I drank tea.", themes: [{ name: "Tea!", direction: "hurting" }, { name: "rain", direction: "helping" }, { name: "rain", direction: "helping" }, { name: "music", direction: "helping" }] },
    { text: "I enjoyed the rain; too much चाय.", themes: [{ name: "चाय", direction: "hurting" }, { name: "rain", direction: "helping" }] },
    { text: "No themes", themes: [{ name: "phone", direction: "hurting" }] },
  ];
  const dashboard = buildDashboard(entries);
  assert.deepEqual(dashboard.hurting, [{ name: "chai", count: 2, total: 3 }]);
  assert.deepEqual(dashboard.helping, [{ name: "rain", count: 2, total: 3 }]);
});

test("two-word mentions group with obvious single-word synonyms", () => {
  const dashboard = buildDashboard([{ themes: [{ name: "played cricket", direction: "helping" }, { name: "phone stuck", direction: "hurting" }] }, { themes: [{ name: "cricket", direction: "helping" }, { name: "scrolling", direction: "hurting" }] }]);
  assert.deepEqual(dashboard.helping, [{ name: "cricket", count: 2, total: 2 }]);
  assert.deepEqual(dashboard.hurting, [{ name: "phone", count: 2, total: 2 }]);
});

test("single-entry and tied themes are omitted", () => {
  const dashboard = buildDashboard([{ themes: [{ name: "chai", direction: "helping" }, { name: "phone", direction: "hurting" }] }, { themes: [{ name: "chai", direction: "hurting" }] }]);
  assert.deepEqual(dashboard.helping, []);
  assert.deepEqual(dashboard.hurting, []);
});

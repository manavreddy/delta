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
  const entries = [{ text: "gym gym", verdict: "better", self_rating: 8, goals: [{ committed: true, kept: true }] }, { text: "gym and phone", verdict: "same", self_rating: 6 }, { text: "phone", verdict: "worse", goal_reports: [{ goal: "gym", kept: false }] }];
  const dashboard = buildDashboard(entries);
  assert.deepEqual([dashboard.entriesLogged, dashboard.betterDays, dashboard.goalsKept, dashboard.averageRating], [3, 1, 1, 7]);
  assert.deepEqual(dashboard.helping.find((theme) => theme.name === "Gym"), { name: "Gym", count: 2, total: 2 });
  assert.deepEqual(dashboard.hurting.find((theme) => theme.name === "Gym"), { name: "Gym", count: 1, total: 1 });
});

test("distractions and missed goals are not presented as helping", () => {
  const entries = [
    { verdict: "better", text: "Went to the gym but wasted time on my phone.", better: "You went to the gym.", slipped: "You scrolled on your phone." },
    { verdict: "same", text: "I missed the gym.", slipped: "I missed the gym.", goals: [{ text: "Go to the gym", committed: true, kept: false }] },
    { verdict: "worse", text: "My phone distracted me.", slipped: "I spent too long scrolling." },
  ];
  const dashboard = buildDashboard(entries);
  assert.equal(dashboard.helping.some((theme) => theme.name === "Phone"), false);
  assert.deepEqual(dashboard.helping.find((theme) => theme.name === "Gym"), { name: "Gym", count: 1, total: 2 });
  assert.equal(dashboard.hurting.some((theme) => theme.name === "Phone"), true);
});

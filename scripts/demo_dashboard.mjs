import { readFileSync } from "node:fs";
import { buildDashboard } from "../web/src/dashboard.js";

const demo = JSON.parse(readFileSync(new URL("../data/demo.json", import.meta.url), "utf8"));
const dashboard = buildDashboard(demo.entries);
console.log(JSON.stringify({ pattern: demo.pattern, entriesLogged: dashboard.entriesLogged, betterDays: dashboard.betterDays, goalsKept: dashboard.goalsKept, averageRating: dashboard.averageRating, helping: dashboard.helping, hurting: dashboard.hurting }, null, 2));

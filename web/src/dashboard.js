const THEME_SYNONYMS = new Map([
  ["tea", "chai"], ["chai", "chai"], ["चाय", "chai"],
  ["phone", "phone"], ["mobile", "phone"], ["scrolling", "phone"],
  ["apps", "applications"], ["application", "applications"], ["applications", "applications"], ["apply", "applications"], ["applied", "applications"],
  ["gym", "gym"], ["workout", "gym"], ["workouts", "gym"],
  ["dsa", "dsa"], ["coding", "dsa"], ["leetcode", "dsa"],
  ["cricket", "cricket"],
]);

export function normalizeThemeName(name) {
  if (typeof name !== "string") return "";
  const normalized = name.normalize("NFC").toLowerCase().trim().replace(/\p{P}/gu, "").replace(/\s+/g, " ");
  if (normalized.split(" ").length > 2) return "";
  let canonical = THEME_SYNONYMS.get(normalized) || normalized;
  if (canonical.includes(" ")) {
    const matches = new Set(canonical.split(" ").filter((word) => THEME_SYNONYMS.has(word)).map((word) => THEME_SYNONYMS.get(word)));
    if (matches.size === 1) canonical = [...matches][0];
  }
  return canonical.length <= 40 && /^[a-z]+(?: [a-z]+)?$/.test(canonical) ? canonical : "";
}

const TECHNIQUES = [
  { id: "phone", text: "Keep the phone in another room while working" },
  { id: "sleep", text: "Fixed wind-down at 10:30, lights out by 11" },
  { id: "walk", text: "A 20-minute walk after class" },
  { id: "focus", text: "Pomodoro: 25 minutes on, 5 off, three rounds" },
];

export function themeCounts(entries) {
  const counts = new Map();
  for (const entry of entries) {
    const perEntry = new Map();
    for (const theme of entry.themes || []) {
      const name = normalizeThemeName(theme?.name);
      if (!name || !["helping", "hurting"].includes(theme.direction)) continue;
      if (!perEntry.has(name) || theme.direction === "hurting") perEntry.set(name, theme.direction);
    }
    for (const [name, direction] of perEntry) {
      if (!counts.has(name)) counts.set(name, { helping: 0, hurting: 0 });
      counts.get(name)[direction]++;
    }
  }
  const result = { helping: [], hurting: [] };
  for (const [name, values] of counts) {
    // A tie has no higher-count direction, so leave it unclassified.
    if (values.helping === values.hurting) continue;
    const direction = values.helping > values.hurting ? "helping" : "hurting";
    if (values[direction] >= 2) result[direction].push({ name, count: values[direction], total: entries.length });
  }
  for (const list of Object.values(result)) list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return result;
}

export function techniquesFor(entries) {
  if (!entries.length) return [];
  const phoneSlips = entries.filter((entry) => /\bphone\b|\bscroll(?:ing|ed)?\b|ఫోన్/i.test(entry.slipped || "")).length;
  const lateSleep = entries.filter((entry) => /\b(?:after|past)\s+midnight\b|\bmidnight\b.{0,45}\b(?:sleep|bed|slept|went|stayed)\b|\b(?:sleep|bed|slept|went|stayed)\b.{0,45}\b(?:after|past)\s+midnight\b|మిడ్\s*నైట్\s*దాటి/i.test([entry.text, entry.slipped].filter(Boolean).join(" "))).length;
  const hasMovement = entries.some((entry) => /\bgym\b|\bwalk(?:ing|ed)?\b|జిమ్|వాక్/i.test(entry.text || ""));
  const hasFocus = entries.some((entry) => /\b(?:focus(?:ed)?|deep)\s+(?:work|session|block)\b|\b(?:work|worked|working)\s+(?:in\s+)?(?:a\s+)?(?:focused|focus)\s+(?:block|session)\b|\bpomodoro\b/i.test(entry.text || ""));
  const matches = { phone: phoneSlips >= 2, sleep: lateSleep >= 2, walk: !hasMovement, focus: !hasFocus };
  return TECHNIQUES.filter((rule) => matches[rule.id]).slice(0, 2);
}

export function buildDashboard(entries) {
  const themes = themeCounts(entries);
  const ratings = entries.map((entry) => entry.self_rating).filter((rating) => typeof rating === "number" && rating >= 1 && rating <= 10);
  return {
    entriesLogged: entries.length,
    betterDays: entries.filter((entry) => entry.verdict === "better").length,
    goalsKept: entries.reduce((count, entry) => count + (entry.goals || []).filter((goal) => goal.committed && goal.kept === true).length, 0),
    averageRating: ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null,
    helping: themes.helping,
    hurting: themes.hurting,
    techniques: techniquesFor(entries),
  };
}

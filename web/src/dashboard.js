const THEMES = [
  ["Chai", /\b(?:chai|tea)\b|चाय/i],
  ["DSA", /\bdsa\b|डी\s*एस\s*ए|डीएससी/i],
  ["Applications", /\bapplications?\b|एप्लीकेशन|अप्लाई/i],
  ["Cricket", /\bcricket\b|क्रिकेट/i],
  ["Gym", /\bgym\b|జిమ్|जिम/i],
  ["Walking", /\bwalk(?:ing|ed)?\b|వాక్/i],
  ["Phone", /\bphone\b|\bscroll(?:ing|ed)?\b|ఫోన్|फोन/i],
  ["Sleep", /\bsleep(?:ing)?\b|\bslept\b|\bmidnight\b|స్లీప్|మిడ్\s*నైట్|सो(?:ना|या|ई|ने)|जगा/i],
  ["Work", /\bwork(?:ing|ed)?\b|\bcode\b|\bcoding\b|\bbackend\b|\bback end\b|కోడింగ్|బ్యాక్\s*ఎండ్/i],
  ["Family", /\bfamily\b|\bparents?\b|కుటుంబం/i],
  ["Friends", /\bfriends?\b|స్నేహితులు/i],
  ["Rest", /\brest(?:ed|ing)?\b|\brelax(?:ed|ing)?\b/i],
];

const TECHNIQUES = [
  { id: "phone", text: "Keep the phone in another room while working" },
  { id: "sleep", text: "Fixed wind-down at 10:30, lights out by 11" },
  { id: "walk", text: "A 20-minute walk after class" },
  { id: "focus", text: "Pomodoro: 25 minutes on, 5 off, three rounds" },
];

function themeCounts(entries, { helping = false } = {}) {
  return THEMES.map(([name, expression]) => ({
    name,
    count: entries.filter((entry) => {
      const missed = [...(entry.goals || []).filter((goal) => goal.kept === false).map((goal) => goal.text), ...(entry.goal_reports || []).filter((goal) => goal.kept === false).map((goal) => goal.goal)];
      if (helping) {
        // A better day can still contain distractions or missed goals.
        if (name === "Phone" || expression.test([entry.slipped, ...missed].filter(Boolean).join(" "))) return false;
        return expression.test([entry.text, entry.better].filter(Boolean).join(" "));
      }
      return expression.test([entry.text, entry.better, entry.slipped, ...missed].filter(Boolean).join(" "));
    }).length,
    total: entries.length,
  })).filter((theme) => theme.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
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
  const helpful = entries.filter((entry) => entry.verdict === "better" || entry.verdict === "same");
  const hurting = entries.filter((entry) => entry.verdict === "worse" || (entry.goals || []).some((goal) => goal.committed && goal.kept === false) || (entry.goal_reports || []).some((goal) => goal.kept === false));
  const ratings = entries.map((entry) => entry.self_rating).filter((rating) => typeof rating === "number" && rating >= 1 && rating <= 10);
  return {
    entriesLogged: entries.length,
    betterDays: entries.filter((entry) => entry.verdict === "better").length,
    goalsKept: entries.reduce((count, entry) => count + (entry.goals || []).filter((goal) => goal.committed && goal.kept === true).length, 0),
    averageRating: ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null,
    helping: themeCounts(helpful, { helping: true }),
    hurting: themeCounts(hurting),
    techniques: techniquesFor(entries),
  };
}

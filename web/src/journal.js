export function journalEditable(date, now = Date.now()) {
  const start = Date.parse(`${date}T00:00:00+05:30`);
  return Number.isFinite(start) && now >= start && now < start + 26 * 60 * 60 * 1000;
}

export async function startAgain(storage, setState, setScreen, confirm, resetHistory) {
  if (!confirm("Do you really want to wipe out your saved days? These are the days you can remember you overcame when you are at your best.")) return;
  if (!confirm("Are you absolutely sure? This permanently removes your entries, goals, ratings, and reflections. Your handle and profile will stay.")) return;
  const handle = storage.getItem("delta-handle");
  if (!handle) throw new Error("Your handle is missing. Please reload and try again.");
  const state = await resetHistory(handle);
  setState(state);
  setScreen("trend");
}

export function safeTranslations(entry) {
  const code = entry?.display_language_code;
  return code && entry?.translations?.language_code === code ? entry.translations : {};
}

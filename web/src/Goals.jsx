import { useEffect, useState } from "react";
import { getState, saveGoals, saveGoalResult } from "./api";
import { Label } from "./Language";

function istDate(offset = 0) {
  return new Date(Date.now() + 330 * 60000 + offset * 86400000).toISOString().slice(0, 10);
}

export function goalOutcome(entry) {
  const committed = (entry.goals || []).filter((goal) => goal.committed);
  if (!committed.length) return null;
  if (committed.some((goal) => goal.kept === false)) return "cross";
  return committed.every((goal) => goal.kept === true) ? "tick" : null;
}

export default function Goals({ state, setState, onContinue }) {
  const [draft, setDraft] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState({});
  const [reasons, setReasons] = useState({});
  const [resultsSaved, setResultsSaved] = useState(false);
  const latestIndex = state.entries.length - 1;
  const latest = state.entries[latestIndex];
  const yesterdayIndex = state.entries.findLastIndex((entry) => (entry.goal_date || entry.date) === istDate(-1) && entry.goals?.some((goal) => goal.committed));
  const yesterday = state.entries[yesterdayIndex];
  useEffect(() => {
    if (latest) setDraft(latest.goals?.map(({ text, committed }) => ({ text, committed })) || [{ text: latest.committed_goal || latest.tomorrow || "", committed: Boolean(latest.committed_goal) }]);
  }, [latestIndex, latest]);
  useEffect(() => {
    const values = {};
    (yesterday?.goals || []).forEach((goal, index) => { if (goal.committed && typeof goal.kept === "boolean") values[index] = goal.kept; });
    setAnswers(values); setReasons({}); setResultsSaved(false);
  }, [yesterdayIndex, yesterday]);
  const updateEntry = (index, entry) => setState((old) => ({ ...old, entries: old.entries.map((item, i) => i === index ? entry : item) }));
  const save = async () => {
    setBusy(true); setError("");
    try { const response = await saveGoals(localStorage.getItem("delta-handle"), latestIndex, draft); updateEntry(latestIndex, response.entry); onContinue(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const submitResults = async () => {
    setBusy(true); setError(""); setResultsSaved(false);
    try {
      const handle = localStorage.getItem("delta-handle");
      for (const [index, kept] of Object.entries(answers)) await saveGoalResult(handle, yesterdayIndex, Number(index), kept, reasons[index] || "");
      setState(await getState(handle)); setResultsSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const yesterdayGoals = (yesterday?.goals || []).map((goal, index) => ({ ...goal, index })).filter((goal) => goal.committed);
  return <>
    {state.entries.length > 0 && <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5"><h2 className="font-medium"><Label>Did you do it?</Label></h2>{yesterdayGoals.length ? <><p className="mt-1 text-sm text-stone-500">Check each goal you completed, or choose No if you missed it.</p><div className="mt-4 space-y-3">{yesterdayGoals.map((goal) => <div key={goal.index} className="rounded-lg border border-stone-200 p-3"><div className="flex items-start gap-3"><input id={`done-${goal.index}`} type="checkbox" checked={answers[goal.index] === true} onChange={(event) => { setResultsSaved(false); setAnswers({ ...answers, [goal.index]: event.target.checked ? true : false }); }} className="mt-1 size-4 accent-accent" /><label htmlFor={`done-${goal.index}`} className="min-w-0 flex-1 text-sm">{goal.text}</label><button type="button" aria-pressed={answers[goal.index] === false} onClick={() => { setResultsSaved(false); setAnswers({ ...answers, [goal.index]: false }); }} className={`rounded-lg border px-3 py-1 text-sm ${answers[goal.index] === false ? "border-accent bg-accent text-white" : "border-stone-300"}`}><Label>No</Label></button></div>{answers[goal.index] === false && <div className="mt-3"><label htmlFor={`reason-${goal.index}`} className="text-sm"><Label>What came in the way?</Label></label><textarea id={`reason-${goal.index}`} value={reasons[goal.index] || ""} maxLength={2000} onChange={(event) => { setResultsSaved(false); setReasons({ ...reasons, [goal.index]: event.target.value }); }} className="mt-2 w-full rounded-lg border border-stone-300 p-2" /><p className="text-xs text-stone-500">Optional — leave blank to skip.</p></div>}</div>)}</div><button disabled={busy || !Object.keys(answers).length} onClick={submitResults} className="mt-4 w-full rounded-xl bg-accent px-4 py-3 font-medium text-white disabled:opacity-50">{busy ? "Saving..." : "Submit answers"}</button>{resultsSaved && <p role="status" className="mt-3 text-sm text-accent">Your answers are saved.</p>}</> : <p className="mt-3 text-sm text-stone-500">No goals were committed for today. Choose goals below for tomorrow.</p>}</section>}
    {latest && ((latest.goal_date || latest.date) === istDate() || !latest.goals?.length) && <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5"><h2 className="text-lg font-semibold"><Label>Tomorrow’s goals</Label></h2><p className="mt-1 text-sm text-stone-500">Choose what you want to work on. You can edit each goal.</p><div className="mt-4 space-y-3">{draft.map((goal, index) => <div key={index} className="flex items-start gap-3 rounded-lg border border-stone-200 p-3"><input type="checkbox" aria-label={`Commit to goal ${index + 1}`} checked={goal.committed} onChange={(event) => { setDraft(draft.map((item, i) => i === index ? { ...item, committed: event.target.checked } : item)); }} className="mt-3 size-4 accent-accent" /><label className="sr-only" htmlFor={`goal-${index}`}>Goal {index + 1}</label><input id={`goal-${index}`} value={goal.text} maxLength={500} placeholder="Add a small goal" onChange={(event) => { setDraft(draft.map((item, i) => i === index ? { ...item, text: event.target.value } : item)); }} className="min-w-0 flex-1 bg-transparent py-2 outline-none" /></div>)}</div>{draft.length < 3 && <button onClick={() => { setDraft([...draft, { text: "", committed: false }]); }} className="mt-4 text-sm text-accent">+ <Label>Add a goal</Label></button>}<button disabled={busy} onClick={save} className="mt-5 w-full rounded-xl bg-accent px-4 py-3 font-medium text-white">{busy ? "Saving..." : "Submit checklist"}</button></section>}
    {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
  </>;
}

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

export default function Goals({ state, setState }) {
  const [draft, setDraft] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [missed, setMissed] = useState(null);
  const [reason, setReason] = useState("");
  const latestIndex = state.entries.length - 1;
  const latest = state.entries[latestIndex];
  const yesterdayIndex = state.entries.findLastIndex((entry) => entry.date === istDate(-1));
  const yesterday = state.entries[yesterdayIndex];
  useEffect(() => {
    if (latest) setDraft(latest.goals?.map(({ text, committed }) => ({ text, committed })) || [{ text: latest.committed_goal || latest.tomorrow || "", committed: Boolean(latest.committed_goal) }]);
  }, [latestIndex, latest]);
  const updateEntry = (index, entry) => setState((old) => ({ ...old, entries: old.entries.map((item, i) => i === index ? entry : item) }));
  const save = async () => {
    setBusy(true); setError("");
    try { const response = await saveGoals(localStorage.getItem("delta-handle"), latestIndex, draft); updateEntry(latestIndex, response.entry); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const mark = async (index, kept, explanation = "") => {
    setBusy(true); setError("");
    try { const handle = localStorage.getItem("delta-handle"); await saveGoalResult(handle, yesterdayIndex, index, kept, explanation); setState(await getState(handle)); setMissed(null); setReason(""); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const yesterdayGoals = yesterday?.goals || (yesterday?.tomorrow ? [{ text: yesterday.committed_goal || yesterday.tomorrow, committed: Boolean(yesterday.committed_goal), kept: null }] : []);
  return <>
    {yesterday && <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5"><h2 className="font-medium"><Label>Did you do it?</Label></h2>{yesterdayGoals.map((goal, index) => <div key={index} className="mt-4"><p className="text-sm">{goal.text}</p>{goal.committed ? <><div className="mt-2 flex gap-2">{[true, false].map((answer) => <button key={String(answer)} disabled={busy} onClick={() => answer ? mark(index, true) : (setMissed(index), setReason(""))} aria-pressed={goal.kept === answer} className={`rounded-lg border px-3 py-1 text-sm ${goal.kept === answer ? "border-accent bg-accent text-white" : "border-stone-300"}`}><Label>{answer ? "Yes" : "No"}</Label></button>)}</div>{missed === index && <div className="mt-3"><label htmlFor={`reason-${index}`}><Label>What came in the way?</Label></label><textarea id={`reason-${index}`} value={reason} maxLength={2000} onChange={(event) => setReason(event.target.value)} className="mt-2 w-full rounded-lg border border-stone-300 p-2" /><div className="flex gap-4 text-sm text-accent"><button disabled={busy} onClick={() => mark(index, false, reason)}><Label>Save</Label></button><button disabled={busy} onClick={() => mark(index, false, "")}><Label>Skip</Label></button></div></div>}</> : <p className="mt-1 text-xs text-stone-500"><Label>Not committed</Label></p>}</div>)}</section>}
    {latest && latest.date === istDate() && <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5"><h2 className="font-medium"><Label>Tomorrow’s goals</Label></h2><p className="mt-1 text-sm text-stone-500"><Label>Edit a goal, then check it to commit.</Label></p>{draft.map((goal, index) => <div key={index} className="mt-4"><label className="sr-only" htmlFor={`goal-${index}`}>Goal {index + 1}</label><input id={`goal-${index}`} value={goal.text} maxLength={500} onChange={(event) => setDraft(draft.map((item, i) => i === index ? { ...item, text: event.target.value } : item))} className="w-full rounded-lg border border-stone-300 px-3 py-2" /><label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={goal.committed} onChange={(event) => setDraft(draft.map((item, i) => i === index ? { ...item, committed: event.target.checked } : item))} /> <Label>Commit to this for tomorrow</Label></label></div>)}<div className="mt-4 flex gap-3"><button disabled={busy} onClick={save} className="rounded-lg bg-accent px-4 py-2 text-sm text-white"><Label>Save goals</Label></button>{draft.length < 3 && <button onClick={() => setDraft([...draft, { text: "", committed: false }])} className="text-sm text-accent"><Label>Add a goal</Label></button>}</div></section>}
    {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
  </>;
}

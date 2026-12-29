import { useEffect, useRef, useState } from "react";
import Goals, { goalOutcome } from "./Goals";
import { LanguageContext, Label, ReflectionText } from "./Language";
import SelfReport from "./SelfReport";
import ProfileEditor from "./ProfileEditor";
import Checkin from "./Checkin.jsx";
import { needsCheckin } from "./checkin";
import { journalEditable, safeTranslations, startAgain } from "./journal";
import { buildDashboard } from "./dashboard";
import RatingsChart from "./RatingsChart";
import VoiceAnswer from "./VoiceAnswer";
import { classifyThemes, getState, resetHistory, saveEntry, saveProfile } from "./api";

const QUESTIONS = [
  ["working_on", "What are you working on right now?"],
  ["good_day", "What does a good day look like for you?"],
  ["putting_off", "What do you keep putting off?"],
  ["wake_time", "What time do you usually wake up?"],
];

const emptyState = { profile: {}, entries: [] };
const badgeTone = { better: "bg-emerald-100 text-emerald-800", same: "bg-stone-200 text-stone-700", worse: "bg-red-100 text-red-800" };
const dotTone = { better: "bg-emerald-500", same: "bg-stone-400", worse: "bg-red-500" };

function Badge({ verdict, score }) {
  if (!verdict) return <span className="text-xs text-stone-500"><Label>First entry</Label></span>;
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${badgeTone[verdict]}`}><Label>{verdict}</Label>{typeof score === "number" ? ` · ${Math.round(score * 100)}%` : ""}</span>;
}

function TrendStrip({ entries }) {
  return <div className="mt-9 border-t border-stone-200 pt-5"><p className="mb-3 text-xs font-medium uppercase tracking-widest text-stone-500"><Label>Last 7 days</Label></p><div className="flex justify-between gap-2">{entries.slice(-7).map((entry, index) => <div className="min-w-0 flex-1 text-center" key={`${entry.date}-${index}`}><span className={`mx-auto block size-2.5 rounded-full ${dotTone[entry.verdict] || "bg-stone-300"}`} /><span aria-label={goalOutcome(entry) === "tick" ? "All committed goals kept" : goalOutcome(entry) === "cross" ? "A committed goal was not kept" : "Goals pending"} className="block h-4 text-xs">{goalOutcome(entry) === "tick" ? "✓" : goalOutcome(entry) === "cross" ? "✕" : ""}</span><span className="mt-2 block truncate text-[10px] text-stone-500">{localStorage.getItem("delta-handle") === "demo" ? `Day ${index + 1}` : entry.date.slice(5)}</span></div>)}</div></div>;
}

function Onboarding({ onComplete }) {
  const [handle, setHandle] = useState("");
  const [step, setStep] = useState(-1);
  const [answers, setAnswers] = useState({ working_on: "", good_day: "", putting_off: "", wake_time: "" });
  const [error, setError] = useState("");
  const openDemo = async () => {
    try { const state = await getState("demo"); if (state.entries.length !== 4) throw new Error("The demo is not ready yet."); localStorage.setItem("delta-handle", "demo"); onComplete("demo", state); }
    catch (err) { setError(err.message); }
  };
  const submitHandle = async (event) => {
    event.preventDefault(); setError("");
    try { const state = await getState(handle); const normalized = handle.trim().toLowerCase(); localStorage.setItem("delta-handle", normalized); if (Object.keys(state.profile).length) onComplete(normalized, state); else { setHandle(normalized); setStep(0); } } catch (err) { setError(err.message); }
  };
  const next = async () => {
    if (step < QUESTIONS.length - 1) return setStep(step + 1);
    try { await saveProfile(handle, answers); onComplete(handle, { profile: answers, entries: [] }); } catch (err) { setError(err.message); }
  };
  if (step === -1) return <section className="pt-20"><p className="mb-3 text-sm text-accent">Delta</p><h1 className="text-3xl font-semibold tracking-tight">A small daily reflection.</h1><p className="mt-3 text-stone-600">Speak about your day for one minute. Keep the useful part.</p><form onSubmit={submitHandle} className="mt-10"><label className="text-sm font-medium" htmlFor="handle">Pick a name for yourself (handle)</label><VoiceAnswer value={handle} onChange={(value) => setHandle(value.trim().replace(/[^a-zA-Z0-9_-]/g, ""))} label="Speak your handle" /><button className="mt-4 w-full rounded-xl bg-accent px-4 py-3 font-medium text-white">Continue</button></form><button type="button" onClick={openDemo} className="mt-4 w-full rounded-xl border border-stone-300 px-4 py-3 text-accent">See a demo</button>{error && <p className="mt-4 text-sm text-red-700">{error}</p>}</section>;
  const [key, question] = QUESTIONS[step];
  return <section className="pt-20"><p className="text-sm text-accent">A little context · {step + 1}/4</p><h1 className="mt-3 text-3xl font-semibold tracking-tight"><Label>{question}</Label></h1><VoiceAnswer key={key} value={answers[key]} onChange={(value) => setAnswers({ ...answers, [key]: value })} /><div className="mt-4 flex gap-3"><button onClick={next} className="flex-1 rounded-xl bg-accent px-4 py-3 font-medium text-white">{step === 3 ? "Finish" : "Continue"}</button><button onClick={() => { setAnswers({ ...answers, [key]: "" }); next(); }} className="rounded-xl px-4 py-3 text-stone-600">Skip</button></div>{error && <p className="mt-4 text-sm text-red-700">{error}</p>}</section>;
}

function Home({ state, setState, goTrend, createHandle }) {
  const [editingProfile, setEditingProfile] = useState(false);
  const [checkin, setCheckin] = useState(false);
  const [checkinDoneFor, setCheckinDoneFor] = useState(null);
  const [longEntry, setLongEntry] = useState(false);
  const [recording, setRecording] = useState(false); const [seconds, setSeconds] = useState(60); const [loading, setLoading] = useState(false); const [error, setError] = useState("");
  const recorder = useRef(null); const stream = useRef(null); const timer = useRef(null);
  useEffect(() => () => { clearInterval(timer.current); stream.current?.getTracks().forEach((track) => track.stop()); }, []);
  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();
  const start = async () => { setError(""); const limit = longEntry ? 300 : 60; try { stream.current = await navigator.mediaDevices.getUserMedia({ audio: true }); const chunks = []; const media = new MediaRecorder(stream.current); recorder.current = media; media.ondataavailable = (e) => e.data.size && chunks.push(e.data); media.onstop = async () => { clearInterval(timer.current); stream.current?.getTracks().forEach((track) => track.stop()); setRecording(false); setLoading(true); try { const result = await saveEntry(localStorage.getItem("delta-handle"), new Blob(chunks, { type: media.mimeType || "audio/webm" }), longEntry); setState((old) => ({ ...old, entries: [...old.entries, result.entry], ...(result.pattern ? { pattern: result.pattern } : {}) })); } catch (err) { setError(err.message); } finally { setLoading(false); setSeconds(limit); } }; media.start(); setRecording(true); setSeconds(limit); timer.current = setInterval(() => setSeconds((current) => { if (current <= 1) { stop(); return 0; } return current - 1; }), 1000); } catch (err) { setError("Microphone access is needed to record your entry."); } };
  const latest = state.entries.at(-1);
  const beginRecording = () => {
    if (needsCheckin(state.entries.length) && checkinDoneFor !== state.entries.length) { setCheckin(true); return; }
    start();
  };
  return <section className="pt-12"><header className="flex items-center justify-between"><div><p className="text-sm text-accent">Delta</p><h1 className="mt-1 text-2xl font-semibold"><Label>Today</Label></h1></div><button onClick={goTrend} className="text-sm text-accent underline underline-offset-4">Dashboard</button></header>{localStorage.getItem("delta-handle") === "demo" && <section className="mt-5 rounded-xl border border-stone-200 bg-white p-4 text-sm"><p>This is a demo profile — record your own to start yours</p><button onClick={createHandle} className="mt-2 text-accent underline">Create a new handle</button><div className="mt-4 space-y-3">{state.entries.slice(0, 4).map((entry, i) => <div key={i}><p>Day {i + 1}</p><audio controls preload="none" src={`/api/demo-audio/${i + 1}`} className="mt-1 w-full" /></div>)}</div></section>}<button onClick={() => setEditingProfile(!editingProfile)} className="mt-4 text-sm text-accent underline"><Label>Edit my profile</Label></button>{editingProfile && <ProfileEditor state={state} setState={setState} close={() => setEditingProfile(false)} />}{checkin && <Checkin state={state} setState={setState} done={() => { setCheckin(false); setCheckinDoneFor(state.entries.length); }} />}<div className="mt-12 text-center"><label className="mb-4 flex justify-center gap-2 text-sm"><input type="checkbox" checked={longEntry} disabled={recording || loading} onChange={(event) => setLongEntry(event.target.checked)} />Long entry (up to 5 minutes)</label><button onClick={recording ? stop : beginRecording} disabled={loading} className={`mx-auto grid size-36 place-items-center rounded-full border-8 text-base font-medium ${recording ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-100 bg-accent text-white"}`}>{loading ? <Label>Listening...</Label> : recording ? <><Label>Stop</Label> {seconds}s</> : <Label>Record</Label>}</button><p className="mt-4 text-sm text-stone-500">{recording ? <Label>Recording your minute</Label> : longEntry ? "Up to 5 minutes" : <Label>Up to 60 seconds</Label>}</p></div>{error && <p className="mt-7 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}{latest && <article className="mt-10 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-sm text-stone-500">{latest.date}</p><span><Badge verdict={latest.verdict} score={latest.score} />{latest.self_rating != null && <span className="ml-2 text-sm">{latest.self_rating}/10</span>}</span></div><p className="mt-5 leading-7 text-stone-700">{latest.text}</p><dl className="mt-6 space-y-5"><div><dt className="text-xs font-medium uppercase tracking-widest text-accent"><Label>Better than yesterday</Label></dt><dd className="mt-1"><ReflectionText entry={latest} field="better" /></dd></div><div><dt className="text-xs font-medium uppercase tracking-widest text-accent"><Label>Slipped</Label></dt><dd className="mt-1"><ReflectionText entry={latest} field="slipped" /></dd></div><div><dt className="text-xs font-medium uppercase tracking-widest text-accent"><Label>Tomorrow</Label></dt><dd className="mt-1"><ReflectionText entry={latest} field="tomorrow" /></dd></div></dl>{state.pattern && <p className="mt-5 border-t border-stone-100 pt-4 text-sm text-stone-500">{state.pattern}</p>}</article>}<Goals state={state} setState={setState} onContinue={goTrend} />{latest && journalEditable(latest.date) && <SelfReport entry={latest} index={state.entries.length - 1} setState={setState} onSaved={goTrend} />}<TrendStrip entries={state.entries} /></section>;
}

function Trend({ entries, setState, goHome, onStartAgain, resetError }) {
  const [editing, setEditing] = useState(null);
  const [themeLoading, setThemeLoading] = useState(false);
  const [themeError, setThemeError] = useState("");
  const [themeRetry, setThemeRetry] = useState(0);
  useEffect(() => {
    if (!entries.some((entry) => entry.theme_version !== 2 || !Array.isArray(entry.themes))) return;
    let active = true;
    setThemeLoading(true); setThemeError("");
    classifyThemes(localStorage.getItem("delta-handle"))
      .then((updated) => { if (active) { setThemeLoading(false); setState((old) => old.entries === entries ? updated : old); } })
      .catch((error) => { if (active) { setThemeLoading(false); setThemeError(error.message); } });
    return () => { active = false; };
  }, [entries, setState, themeRetry]);
  const handle = localStorage.getItem("delta-handle");
  const latestIndex = entries.length - 1;
  const latest = entries[latestIndex];
  const data = buildDashboard(entries);
  const stats = [["Entries logged", data.entriesLogged], ["Days marked better", data.betterDays], ["Goals kept", data.goalsKept], ["Average self-rating", data.averageRating == null ? "—" : Number(data.averageRating.toFixed(1))]];
  const themeList = (themes) => themeLoading ? <p className="mt-3 text-sm text-stone-500">Understanding your entries...</p> : themes.length ? <ul className="mt-3 space-y-2">{themes.map((theme) => <li key={theme.name} className="flex justify-between gap-4 text-sm"><span>{theme.name}</span><span className="text-stone-500">{theme.count} of {theme.total} entries</span></li>)}</ul> : <p className="mt-3 text-sm text-stone-500">Not enough information yet.</p>;
  return <section className="pt-12"><div className="flex justify-between"><span className="text-sm text-accent">Delta</span><button onClick={onStartAgain} className="text-sm text-accent underline">Start again</button></div><h1 className="mt-5 text-3xl font-semibold tracking-tight">Dashboard</h1>{handle && <p className="mt-1 text-sm text-stone-500">Your handle: <span className="font-medium text-stone-700">{handle}</span></p>}<RatingsChart entries={entries} />{resetError && <p role="alert" className="mt-3 text-sm text-red-700">{resetError}</p>}<button onClick={goHome} className="mt-5 w-full rounded-xl bg-accent px-4 py-3 font-medium text-white">Open today’s journal</button><div className="mt-7 grid grid-cols-2 gap-3">{stats.map(([label, value]) => <div key={label} className="rounded-xl border border-stone-200 bg-white p-4"><p className="text-2xl font-semibold">{value}</p><p className="mt-1 text-xs text-stone-500">{label}</p></div>)}</div>{themeError && <div role="alert" className="mt-4 text-sm text-red-700"><p>{themeError}</p><button onClick={() => setThemeRetry((value) => value + 1)} className="underline">Retry themes</button></div>}<section className="mt-6 rounded-xl border border-stone-200 bg-white p-5"><h2 className="font-medium">What’s helping</h2>{themeList(data.helping)}</section><section className="mt-4 rounded-xl border border-stone-200 bg-white p-5"><h2 className="font-medium">What’s hurting</h2>{themeList(data.hurting)}</section><section className="mt-6"><h2 className="font-medium">Try this</h2><div className="mt-3 space-y-3">{data.techniques.length ? data.techniques.map((technique) => <article key={technique.id} className="rounded-xl border border-stone-200 bg-white p-4 text-sm">{technique.text}</article>) : <p className="text-sm text-stone-500">No suggestions yet.</p>}</div></section>{latest && journalEditable(latest.date) && <section className="mt-6"><button onClick={() => setEditing(editing === latestIndex ? null : latestIndex)} className="text-sm text-accent underline">Edit today's journal</button>{editing === latestIndex && <SelfReport entry={latest} index={latestIndex} setState={setState} editing onSaved={() => setEditing(null)} />}</section>}</section>;
}

export default function App() {
  const [screen, setScreen] = useState("onboarding"); const [state, setState] = useState(emptyState); const [ready, setReady] = useState(false);
  const [resetError, setResetError] = useState("");
  useEffect(() => { const handle = localStorage.getItem("delta-handle"); if (!handle) return setReady(true); getState(handle).then((loaded) => { setState(loaded); if (Object.keys(loaded.profile).length) setScreen("trend"); }).catch(() => localStorage.removeItem("delta-handle")).finally(() => setReady(true)); }, []);
  const complete = (handle, loaded) => { setState(loaded); setScreen(handle === "demo" ? "home" : "trend"); };
  const reset = async () => {
    setResetError("");
    try { await startAgain(localStorage, setState, setScreen, (message) => window.confirm(message), resetHistory); }
    catch (error) { setResetError(error.message); }
  };
  if (!ready) return <main className="mx-auto min-h-screen max-w-md px-5"><p className="pt-20 text-sm text-stone-500">Loading Delta…</p></main>;
  return <LanguageContext.Provider value={safeTranslations(state.entries.at(-1))}><main className="mx-auto min-h-screen max-w-md px-5 pb-10">{screen === "onboarding" && <Onboarding onComplete={complete} />}{screen === "home" && <Home state={state} setState={setState} goTrend={() => setScreen("trend")} createHandle={() => { localStorage.removeItem("delta-handle"); setState(emptyState); setScreen("onboarding"); }} />}{screen === "trend" && <Trend entries={state.entries} setState={setState} goHome={() => setScreen("home")} onStartAgain={reset} resetError={resetError} />}</main></LanguageContext.Provider>;
}

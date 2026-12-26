import { useEffect, useRef, useState } from "react";
import { getState, saveEntry, saveProfile, speak } from "./api";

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
  if (!verdict) return <span className="text-xs text-stone-500">First entry</span>;
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${badgeTone[verdict]}`}>{verdict}{typeof score === "number" ? ` · ${Math.round(score * 100)}%` : ""}</span>;
}

function TrendStrip({ entries }) {
  return <div className="mt-9 border-t border-stone-200 pt-5"><p className="mb-3 text-xs font-medium uppercase tracking-widest text-stone-500">Last 7 days</p><div className="flex justify-between gap-2">{entries.slice(-7).map((entry, index) => <div className="min-w-0 flex-1 text-center" key={`${entry.date}-${index}`}><span className={`mx-auto block size-2.5 rounded-full ${dotTone[entry.verdict] || "bg-stone-300"}`} /><span className="mt-2 block truncate text-[10px] text-stone-500">{entry.date.slice(5)}</span></div>)}</div></div>;
}

function Onboarding({ onComplete }) {
  const [handle, setHandle] = useState("");
  const [step, setStep] = useState(-1);
  const [answers, setAnswers] = useState({ working_on: "", good_day: "", putting_off: "", wake_time: "" });
  const [error, setError] = useState("");
  const submitHandle = async (event) => {
    event.preventDefault(); setError("");
    try { const state = await getState(handle); const normalized = handle.trim().toLowerCase(); localStorage.setItem("delta-handle", normalized); if (Object.keys(state.profile).length) onComplete(normalized, state); else { setHandle(normalized); setStep(0); } } catch (err) { setError(err.message); }
  };
  const next = async () => {
    if (step < QUESTIONS.length - 1) return setStep(step + 1);
    try { await saveProfile(handle, answers); onComplete(handle, { profile: answers, entries: [] }); } catch (err) { setError(err.message); }
  };
  if (step === -1) return <section className="pt-20"><p className="mb-3 text-sm text-accent">Delta</p><h1 className="text-3xl font-semibold tracking-tight">A small daily reflection.</h1><p className="mt-3 text-stone-600">Speak about your day for one minute. Keep the useful part.</p><form onSubmit={submitHandle} className="mt-10"><label className="text-sm font-medium" htmlFor="handle">Pick a name for yourself (handle)</label><input id="handle" required maxLength="32" value={handle} onChange={(e) => setHandle(e.target.value)} className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 outline-none focus:border-accent" /><button className="mt-4 w-full rounded-xl bg-accent px-4 py-3 font-medium text-white">Continue</button></form>{error && <p className="mt-4 text-sm text-red-700">{error}</p>}</section>;
  const [key, question] = QUESTIONS[step];
  return <section className="pt-20"><p className="text-sm text-accent">A little context · {step + 1}/4</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">{question}</h1><input autoFocus value={answers[key]} onChange={(e) => setAnswers({ ...answers, [key]: e.target.value })} className="mt-10 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 outline-none focus:border-accent" /><div className="mt-4 flex gap-3"><button onClick={next} className="flex-1 rounded-xl bg-accent px-4 py-3 font-medium text-white">{step === 3 ? "Finish" : "Continue"}</button><button onClick={() => { setAnswers({ ...answers, [key]: "" }); next(); }} className="rounded-xl px-4 py-3 text-stone-600">Skip</button></div>{error && <p className="mt-4 text-sm text-red-700">{error}</p>}</section>;
}

function Home({ state, setState, goTrend }) {
  const [recording, setRecording] = useState(false); const [seconds, setSeconds] = useState(60); const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const [muted, setMuted] = useState(() => localStorage.getItem("delta-muted") === "true");
  const recorder = useRef(null); const stream = useRef(null); const timer = useRef(null);
  useEffect(() => () => { clearInterval(timer.current); stream.current?.getTracks().forEach((track) => track.stop()); }, []);
  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();
  const start = async () => { setError(""); try { stream.current = await navigator.mediaDevices.getUserMedia({ audio: true }); const chunks = []; const media = new MediaRecorder(stream.current); recorder.current = media; media.ondataavailable = (e) => e.data.size && chunks.push(e.data); media.onstop = async () => { clearInterval(timer.current); stream.current?.getTracks().forEach((track) => track.stop()); setRecording(false); setLoading(true); try { const result = await saveEntry(localStorage.getItem("delta-handle"), new Blob(chunks, { type: media.mimeType || "audio/webm" })); setState((old) => ({ ...old, entries: [...old.entries, result.entry], ...(result.pattern ? { pattern: result.pattern } : {}) })); } catch (err) { setError(err.message); } finally { setLoading(false); setSeconds(60); } }; media.start(); setRecording(true); setSeconds(60); timer.current = setInterval(() => setSeconds((current) => { if (current <= 1) { stop(); return 0; } return current - 1; }), 1000); } catch (err) { setError("Microphone access is needed to record your entry."); } };
  const latest = state.entries.at(-1);
  const play = async () => { if (muted || !latest) return; try { const text = `Better than yesterday: ${latest.better}. Slipped: ${latest.slipped}. Tomorrow: ${latest.tomorrow}.`; const result = await speak(text); const audio = new Audio(`data:audio/wav;base64,${result.audio_base64}`); await audio.play(); } catch (err) { setError(err.message); } };
  const toggleMute = () => { const value = !muted; setMuted(value); localStorage.setItem("delta-muted", String(value)); };
  return <section className="pt-12"><header className="flex items-center justify-between"><div><p className="text-sm text-accent">Delta</p><h1 className="mt-1 text-2xl font-semibold">Today</h1></div><button onClick={goTrend} className="text-sm text-accent underline underline-offset-4">Trend</button></header><div className="mt-12 text-center"><button onClick={recording ? stop : start} disabled={loading} className={`mx-auto grid size-36 place-items-center rounded-full border-8 text-base font-medium ${recording ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-100 bg-accent text-white"}`}>{loading ? "Listening..." : recording ? `Stop · ${seconds}s` : "Record"}</button><p className="mt-4 text-sm text-stone-500">{recording ? "Recording your minute" : "Up to 60 seconds"}</p></div>{error && <p className="mt-7 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}{latest && <article className="mt-10 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-sm text-stone-500">{latest.date}</p><Badge verdict={latest.verdict} score={latest.score} /></div><p className="mt-5 leading-7 text-stone-700">{latest.text}</p><dl className="mt-6 space-y-5"><div><dt className="text-xs font-medium uppercase tracking-widest text-accent">Better than yesterday</dt><dd className="mt-1">{latest.better}</dd></div><div><dt className="text-xs font-medium uppercase tracking-widest text-accent">Slipped</dt><dd className="mt-1">{latest.slipped}</dd></div><div><dt className="text-xs font-medium uppercase tracking-widest text-accent">Tomorrow</dt><dd className="mt-1">{latest.tomorrow}</dd></div></dl><div className="mt-6 flex items-center gap-3"><button onClick={play} className="rounded-lg border border-stone-300 px-3 py-2 text-sm">Play reflection</button><button onClick={toggleMute} className="text-sm text-stone-600">{muted ? "Unmute" : "Mute"}</button></div>{state.pattern && <p className="mt-5 border-t border-stone-100 pt-4 text-sm text-stone-500">{state.pattern}</p>}</article>}<TrendStrip entries={state.entries} /></section>;
}

function Trend({ entries, goHome }) { return <section className="pt-12"><button onClick={goHome} className="text-sm text-accent underline underline-offset-4">Back to today</button><h1 className="mt-5 text-3xl font-semibold tracking-tight">Your recent days</h1><div className="mt-8 space-y-4">{entries.slice(-7).reverse().map((entry, index) => <article key={`${entry.date}-${index}`} className="rounded-xl border border-stone-200 bg-white p-4"><div className="flex justify-between"><span className="text-sm text-stone-500">{entry.date}</span><Badge verdict={entry.verdict} score={entry.score} /></div><p className="mt-4 text-sm"><span className="font-medium text-accent">Better</span> · {entry.better}</p><p className="mt-2 text-sm"><span className="font-medium text-accent">Slipped</span> · {entry.slipped}</p></article>)}</div></section>; }

export default function App() {
  const [screen, setScreen] = useState("onboarding"); const [state, setState] = useState(emptyState); const [ready, setReady] = useState(false);
  useEffect(() => { const handle = localStorage.getItem("delta-handle"); if (!handle) return setReady(true); getState(handle).then((loaded) => { setState(loaded); if (Object.keys(loaded.profile).length) setScreen("home"); }).catch(() => localStorage.removeItem("delta-handle")).finally(() => setReady(true)); }, []);
  const complete = (_, loaded) => { setState(loaded); setScreen("home"); };
  if (!ready) return <main className="mx-auto min-h-screen max-w-md px-5"><p className="pt-20 text-sm text-stone-500">Loading Delta…</p></main>;
  return <main className="mx-auto min-h-screen max-w-md px-5 pb-10">{screen === "onboarding" && <Onboarding onComplete={complete} />}{screen === "home" && <Home state={state} setState={setState} goTrend={() => setScreen("trend")} />}{screen === "trend" && <Trend entries={state.entries} goHome={() => setScreen("home")} />}</main>;
}

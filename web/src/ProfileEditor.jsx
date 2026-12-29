import { useState } from "react";
import { saveProfile } from "./api";
import { Label } from "./Language";
import VoiceAnswer from "./VoiceAnswer";

const questions = [["working_on", "What are you working on right now?"], ["good_day", "What does a good day look like for you?"], ["putting_off", "What do you keep putting off?"], ["wake_time", "What time do you usually wake up?"]];

export default function ProfileEditor({ state, setState, close }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({ ...state.profile });
  const [error, setError] = useState("");
  const [key, question] = questions[step];
  const next = async (value = answers[key]) => {
    const updated = { ...answers, [key]: value };
    setAnswers(updated);
    if (step < 3) return setStep(step + 1);
    try { await saveProfile(localStorage.getItem("delta-handle"), updated); setState((old) => ({ ...old, profile: updated })); close(); }
    catch (err) { setError(err.message); }
  };
  return <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5"><h2 className="font-medium"><Label>{question}</Label></h2><VoiceAnswer key={key} value={answers[key] || ""} onChange={(value) => setAnswers({ ...answers, [key]: value })} /><div className="mt-3 flex gap-4 text-sm text-accent"><button onClick={() => next()}><Label>{step === 3 ? "Finish" : "Continue"}</Label></button><button onClick={() => next("")}><Label>Skip</Label></button><button onClick={close}><Label>Cancel</Label></button></div>{error && <p className="text-sm text-red-700">{error}</p>}</section>;
}

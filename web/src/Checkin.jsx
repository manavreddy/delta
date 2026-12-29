import { useState } from "react";
import { saveProfile } from "./api";
import { Label } from "./Language";
import VoiceAnswer from "./VoiceAnswer";

export default function Checkin({ state, setState, done }) {
  const [answer, setAnswer] = useState(state.profile.good_day || "");
  const [error, setError] = useState("");
  const save = async () => {
    try { const profile = { ...state.profile, good_day: answer }; await saveProfile(localStorage.getItem("delta-handle"), profile); setState((old) => ({ ...old, profile })); done(); }
    catch (err) { setError(err.message); }
  };
  return <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5"><label htmlFor="good-day-checkin"><Label>Still the same idea of a good day?</Label></label><VoiceAnswer value={answer} onChange={setAnswer} /><div className="mt-3 flex gap-4 text-sm text-accent"><button onClick={save}><Label>Save</Label></button><button onClick={done}><Label>Skip</Label></button></div>{error && <p className="text-sm text-red-700">{error}</p>}</section>;
}

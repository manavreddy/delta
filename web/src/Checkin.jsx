import { useState } from "react";
import { saveProfile } from "./api";
import { Label } from "./Language";

export default function Checkin({ state, setState, done }) {
  const [answer, setAnswer] = useState(state.profile.good_day || "");
  const [error, setError] = useState("");
  const save = async () => {
    try { const profile = { ...state.profile, good_day: answer }; await saveProfile(localStorage.getItem("delta-handle"), profile); setState((old) => ({ ...old, profile })); done(); }
    catch (err) { setError(err.message); }
  };
  return <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5"><label htmlFor="good-day-checkin"><Label>Still the same idea of a good day?</Label></label><input id="good-day-checkin" value={answer} onChange={(event) => setAnswer(event.target.value)} className="mt-2 w-full rounded-lg border border-stone-300 p-2" /><div className="mt-3 flex gap-4 text-sm text-accent"><button onClick={save}><Label>Save</Label></button><button onClick={done}><Label>Skip</Label></button></div>{error && <p className="text-sm text-red-700">{error}</p>}</section>;
}

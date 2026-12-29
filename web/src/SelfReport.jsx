import { useEffect, useState } from "react";
import { saveSelfReport } from "./api";
import { Label } from "./Language";
import VoiceAnswer from "./VoiceAnswer";

export default function SelfReport({ entry, index, setState, onSaved, editing = false }) {
  const [rating, setRating] = useState(entry.self_rating || "");
  const [wish, setWish] = useState(entry.wished_day || "");
  const [error, setError] = useState("");
  const [reasons, setReasons] = useState((entry.goal_reports || []).map((report) => report.reason || ""));
  useEffect(() => { setRating(entry.self_rating || ""); setWish(entry.wished_day || ""); setReasons((entry.goal_reports || []).map((report) => report.reason || "")); }, [index]);
  const save = async (value = wish) => {
    try {
      const result = await saveSelfReport(localStorage.getItem("delta-handle"), index, Number(rating), value, editing ? reasons : undefined);
      setState((state) => ({ ...state, entries: state.entries.map((item, i) => i === index ? result.entry : item) }));
      setError("");
      onSaved?.();
    } catch (err) { setError(err.message); }
  };
  return <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5">
    <fieldset>
      <legend className="font-medium"><Label>Rate your day from 1 to 10</Label></legend>
      <div className="mt-3 flex w-full justify-between gap-1" role="radiogroup" aria-label="Rate your day from 1 to 10">
        {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => <button key={value} type="button" role="radio" aria-label={`${value} out of 10`} aria-checked={rating === value} onClick={() => { setRating(value); setError(""); }} className="flex h-11 min-w-0 flex-1 items-center justify-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><span aria-hidden="true" className={`size-4 rounded-full border border-accent ${value <= rating ? "bg-accent" : "bg-transparent"}`} /></button>)}
      </div>
      {rating && <p className="mt-1 text-sm text-stone-500">{rating} / 10</p>}
    </fieldset>
    {rating && <><label htmlFor="wish" className="mt-5 block text-sm font-medium"><Label>How would you have liked today to go?</Label></label><VoiceAnswer value={wish} onChange={setWish} />{editing && (entry.goal_reports || []).map((report, i) => report.kept === false && <div key={i} className="mt-3"><label htmlFor={`reason-edit-${i}`}><Label>What came in the way?</Label> {report.goal}</label><VoiceAnswer value={reasons[i] || ""} onChange={(value) => setReasons(reasons.map((reason, j) => i === j ? value : reason))} /></div>)}<div className="mt-2 flex gap-4"><button onClick={() => save()} className="text-sm text-accent"><Label>Save</Label></button><button onClick={() => { setWish(""); save(""); }} className="text-sm text-stone-500"><Label>Skip</Label></button></div></>}
    {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}

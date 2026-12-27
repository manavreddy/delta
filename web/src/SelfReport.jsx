import { useEffect, useState } from "react";
import { saveSelfReport } from "./api";
import { Label } from "./Language";

export default function SelfReport({ entry, index, setState }) {
  const [rating, setRating] = useState(entry.self_rating || "");
  const [wish, setWish] = useState(entry.wished_day || "");
  const [error, setError] = useState("");
  useEffect(() => { setRating(entry.self_rating || ""); setWish(entry.wished_day || ""); }, [index]);
  const save = async (value = wish) => {
    try {
      const result = await saveSelfReport(localStorage.getItem("delta-handle"), index, Number(rating), value);
      setState((state) => ({ ...state, entries: state.entries.map((item, i) => i === index ? result.entry : item) }));
      setError("");
    } catch (err) { setError(err.message); }
  };
  return <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5">
    <label htmlFor="rating" className="font-medium"><Label>Rate your day from 1 to 10</Label></label>
    <select id="rating" value={rating} onChange={(event) => setRating(event.target.value)} className="mt-2 block rounded-lg border border-stone-300 p-2"><option value="">—</option>{Array.from({ length: 10 }, (_, i) => <option key={i + 1}>{i + 1}</option>)}</select>
    {rating && <><label htmlFor="wish" className="mt-5 block text-sm font-medium"><Label>How would you have liked today to go?</Label></label><textarea id="wish" value={wish} onChange={(event) => setWish(event.target.value)} maxLength={2000} className="mt-2 w-full rounded-lg border border-stone-300 p-2" /><div className="mt-2 flex gap-4"><button onClick={() => save()} className="text-sm text-accent"><Label>Save</Label></button><button onClick={() => { setWish(""); save(""); }} className="text-sm text-stone-500"><Label>Skip</Label></button></div></>}
    {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}

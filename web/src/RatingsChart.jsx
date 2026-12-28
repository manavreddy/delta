export default function RatingsChart({ entries }) {
  const recent = entries.slice(-7);
  return <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5" aria-label="Self-rating and Prism verdict confidence for recent entries">
    <h2 className="font-medium">Your recent ratings</h2>
    <p className="mt-1 text-xs text-stone-500">Self-rating is out of 10. Prism shows confidence in its verdict, not a rating of your day.</p>
    {recent.length ? <><div className="mt-5 flex h-40 items-end justify-around gap-2 border-b border-stone-200">{recent.map((entry, index) => {
      const rating = typeof entry.self_rating === "number" && entry.self_rating >= 1 && entry.self_rating <= 10 ? entry.self_rating : null;
      const confidence = typeof entry.score === "number" && entry.score >= 0 && entry.score <= 1 ? entry.score : null;
      return <div key={index} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center" aria-label={`${entry.date}: self-rating ${rating === null ? "not recorded" : `${rating} out of 10`}; Prism confidence ${confidence === null ? "not available" : `${Math.round(confidence * 100)} percent`}`}>
        <div className="flex h-28 items-end justify-center gap-1"><div title={rating === null ? "No self-rating" : `Self-rating: ${rating}/10`} className="w-4 rounded-t bg-accent" style={{ height: `${rating === null ? 0 : rating * 10}%` }} /><div title={confidence === null ? "No Prism score" : `Prism confidence: ${Math.round(confidence * 100)}%`} className="w-4 rounded-t bg-stone-400" style={{ height: `${confidence === null ? 0 : confidence * 100}%` }} /></div>
        <span className="mt-2 truncate text-[10px] text-stone-500">{entry.date?.slice(5) || "—"}</span>
      </div>;
    })}</div><div className="mt-3 flex flex-wrap gap-4 text-xs text-stone-600"><span><span className="mr-1 inline-block size-2 bg-accent" />Self-rating / 10</span><span><span className="mr-1 inline-block size-2 bg-stone-400" />Prism confidence %</span></div></> : <p className="mt-4 text-sm text-stone-500">Your ratings will appear after you log an entry.</p>}
  </section>;
}

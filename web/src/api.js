const request = async (path, options = {}) => {
  const response = await fetch(`/api${path}`, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Something went wrong. Please try again.");
  return payload;
};

export const getState = (handle) => request(`/state?handle=${encodeURIComponent(handle)}`);
export const classifyThemes = (handle) => request("/classify-themes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle }) });
export const transcribeAnswer = (blob) => { const form = new FormData(); form.append("file", blob, "answer.webm"); return request("/transcribe-answer", { method: "POST", body: form }); };
export const resetHistory = (handle) => request("/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, confirmed_once: true, confirmed_twice: true }) });
export const saveProfile = (handle, answers) => request("/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, answers }) });
export const saveEntry = (handle, blob, longEntry = false) => {
  const form = new FormData();
  form.append("handle", handle);
  form.append("file", blob, "entry.webm");
  if (longEntry) form.append("long_entry", "true");
  return request("/entry", { method: "POST", body: form });
};
export const saveGoals = (handle, entry_index, goals) => request("/goals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, entry_index, goals }) });
export const saveGoalResult = (handle, entry_index, goal_index, kept, reason = "") => request("/goal-result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, entry_index, goal_index, kept, reason }) });
export const saveSelfReport = (handle, entry_index, self_rating, wished_day, missed_reasons) => request("/self-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, entry_index, self_rating, wished_day, missed_reasons }) });

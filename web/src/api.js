const request = async (path, options = {}) => {
  const response = await fetch(`/api${path}`, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Something went wrong. Please try again.");
  return payload;
};

export const getState = (handle) => request(`/state?handle=${encodeURIComponent(handle)}`);
export const saveProfile = (handle, answers) => request("/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, answers }) });
export const saveEntry = (handle, blob) => {
  const form = new FormData();
  form.append("handle", handle);
  form.append("file", blob, "entry.webm");
  return request("/entry", { method: "POST", body: form });
};
export const speak = (text) => request("/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
export const saveGoals = (handle, entry_index, goals) => request("/goals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, entry_index, goals }) });
export const saveGoalResult = (handle, entry_index, goal_index, kept, reason = "") => request("/goal-result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, entry_index, goal_index, kept, reason }) });
export const saveSelfReport = (handle, entry_index, self_rating, wished_day) => request("/self-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle, entry_index, self_rating, wished_day }) });

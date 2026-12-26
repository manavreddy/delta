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

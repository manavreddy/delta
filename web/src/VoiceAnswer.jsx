import { useEffect, useRef, useState } from "react";
import { transcribeAnswer } from "./api";

export default function VoiceAnswer({ value, onChange, label = "Record answer" }) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef(null), stream = useRef(null), timer = useRef(null);
  useEffect(() => () => { clearTimeout(timer.current); stream.current?.getTracks().forEach((track) => track.stop()); }, []);
  const start = async () => {
    setError("");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [], media = new MediaRecorder(stream.current);
      recorder.current = media;
      media.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      media.onstop = async () => {
        clearTimeout(timer.current); stream.current?.getTracks().forEach((track) => track.stop()); setRecording(false); setBusy(true);
        try { const result = await transcribeAnswer(new Blob(chunks, { type: media.mimeType || "audio/webm" })); setFallback(result.empty); if (!result.empty) onChange(result.text); }
        catch (err) { setError(err.message); } finally { setBusy(false); }
      };
      media.start(); setRecording(true); timer.current = setTimeout(() => { if (media.state === "recording") media.stop(); }, 30000);
    } catch { setError("Could not access your microphone."); }
  };
  return <div className="mt-2"><button type="button" disabled={busy} onClick={() => recording ? recorder.current?.stop() : start()} className="rounded-lg border border-stone-300 px-3 py-2 text-sm">{busy ? "Listening..." : recording ? "Stop recording" : label}</button>{value && <p className="mt-2 text-sm text-stone-600">{value}</p>}{fallback && <label className="mt-2 block text-sm">We couldn't hear an answer. You can type it instead.<textarea value={value || ""} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 p-2" /></label>}{error && <p className="mt-2 text-sm text-red-700">{error}</p>}</div>;
}

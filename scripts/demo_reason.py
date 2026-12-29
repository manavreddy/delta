"""Attach the supplied day-three demo report to an existing four-entry demo."""

import storage
from scripts.pipeline import pattern

state = storage.read_state("demo")
if len(state["entries"]) != 4:
    raise SystemExit("Expected exactly four demo entries.")
state["entries"][2]["goal_reports"] = [{
    "goal": "sending applications",
    "kept": False,
    "reason": "Applied to 20 already and heard nothing back. Didn't have the heart to send more.",
}]
for entry, rating in zip(state["entries"], (4, 6, 5, 8)):
    entry["self_rating"] = rating
state["pattern"] = pattern(state["entries"])
storage.write_state("demo", state)
print("Demo entries:", len(state["entries"]))
print("Verdicts:", [entry.get("verdict") for entry in state["entries"]])
print("Pattern:", state.get("pattern"))
print("Entries logged:", len(state["entries"]))
print("Days marked better:", sum(entry.get("verdict") == "better" for entry in state["entries"]))
print("Goals kept:", sum(goal.get("committed") is True and goal.get("kept") is True for entry in state["entries"] for goal in entry.get("goals", [])))
print("Average self-rating:", sum(entry["self_rating"] for entry in state["entries"]) / len(state["entries"]))
for day, entry in enumerate(state["entries"], 1):
    print(f"Day {day}:")
    for key in ("text", "better", "slipped", "tomorrow", "verdict", "score", "self_rating"):
        print(f"  {key}: {entry.get(key)}")

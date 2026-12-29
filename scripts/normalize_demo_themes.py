"""Normalize existing demo theme names without making additional model calls."""

import storage
from scripts.pipeline import THEME_CACHE_VERSION, normalize_theme_name


def main() -> None:
    state = storage.read_state("demo")
    for entry in state["entries"]:
        if entry.get("theme_version") != THEME_CACHE_VERSION or not isinstance(entry.get("themes"), list):
            raise RuntimeError("Demo theme cache is incomplete; classify it before normalizing.")
        decisions = {}
        for item in entry["themes"]:
            name, direction = normalize_theme_name(item["name"]), item["direction"]
            if direction not in ("helping", "hurting"):
                raise ValueError("Invalid cached direction")
            if name not in decisions or direction == "hurting":
                decisions[name] = direction
        entry["themes"] = [{"name": name, "direction": direction} for name, direction in sorted(decisions.items())]
    storage.write_state("demo", state)
    print("Normalized theme names for", len(state["entries"]), "demo entries.")


if __name__ == "__main__":
    main()

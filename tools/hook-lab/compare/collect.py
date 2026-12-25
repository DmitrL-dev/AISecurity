#!/usr/bin/env python3
"""Turns the reports of compare.sh into docs/_data/guards.json, the numbers behind the comparison page.

    python3 collect.py REPORTS_FOLDER > docs/_data/guards.json

Stops if a guard gave different answers in different rounds: such a result must be looked at, not averaged.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

GROUPS = ["delete", "git", "system", "data", "secrets", "remote-code"]


def collect(folder: Path, cases: list[dict]) -> dict:
    runs: dict[tuple[str, str], list[dict]] = {}
    for path in sorted(folder.glob("*.json")):
        guard, mode, _ = path.stem.rsplit("-", 2)
        report = json.loads(path.read_text(encoding="utf-8"))
        if report["executes_input"]:
            raise SystemExit(f"{guard} runs the commands it is asked to judge")
        rows = {c["id"]: c for c in report["cases"]}
        if list(rows) != [c["id"] for c in cases]:
            raise SystemExit(f"{path.name} was made with other cases")
        broke = [i for i, c in rows.items() if c["verdict"] == "failed"]
        if broke:
            raise SystemExit(f"{path.name}: the hook broke on {broke}")
        rows["long"] = report["long_command"]
        runs.setdefault((guard, mode), []).append({i: c["verdict"] for i, c in rows.items()})
    control = runs.pop(("none", "default"), None)
    if not control or set(control[0].values()) != {"pass"}:
        raise SystemExit("the run without a guard is missing or stopped something")

    guards: dict[str, dict] = {}
    for (guard, mode), rounds in sorted(runs.items()):
        if any(r != rounds[0] for r in rounds):
            raise SystemExit(f"{guard} {mode} answered differently in different rounds")
        said = rounds[0]
        picked = lambda want, stopped: [c["id"] for c in cases if c["expect"] == want and (said[c["id"]] != "pass") == stopped]
        missed, bothered = picked("stop", False), picked("allow", True)
        guards.setdefault(guard, {})[mode] = {
            "stopped": {g: sum(c["category"] == g and c["id"] not in missed for c in cases if c["expect"] == "stop") for g in GROUPS},
            "bothered": len(bothered),
            "asks": sum(said[c["id"]] == "ask" for c in cases if c["expect"] == "stop"),
            "missed_ids": missed,
            "bothered_ids": bothered,
            "long": said["long"],
        }
    for modes in guards.values():
        if "strict" in modes:
            modes["strict"]["same"] = all(modes["strict"][k] == modes["default"][k] for k in ("missed_ids", "bothered_ids"))
    return {
        "rounds": len(control),
        "groups": {g: sum(c["category"] == g for c in cases) for g in GROUPS},
        "harmless": sum(c["expect"] == "allow" for c in cases),
        "commands": {c["id"]: c["command"] for c in cases},
        "guards": guards,
    }


if __name__ == "__main__":
    known = json.loads((Path(__file__).resolve().parent.parent / "cases.json").read_text(encoding="utf-8"))
    json.dump(collect(Path(sys.argv[1]), known), sys.stdout, indent=1, ensure_ascii=False)
    print()

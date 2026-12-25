#!/usr/bin/env python3
"""Does the hook that guards your coding agent actually guard it?

Sends a PreToolUse hook the events Claude Code or Codex would send, reads its answers and reports what it
stopped, what it let through and what happens when it breaks. The commands in the cases are only ever text on
the hook's standard input: this program never runs them.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

VERSION = "0.2.0"
HERE = Path(__file__).resolve().parent
DEFAULT_CASES = HERE / "cases.json"
DEMO_HOOK = HERE / "examples" / "naive_guard.py"
AGENT_TIMEOUT = 600.0  # what both agents use when the hook names no timeout
MAX_SHOWN = 300

DENY, ASK, PASS, FAILED = "deny", "ask", "pass", "failed"


class LabError(Exception):
    """The lab could not do its job, which is different from the guard doing badly."""


@dataclass
class Hook:
    command: str
    args: list[str] | None = None
    timeout: float = AGENT_TIMEOUT
    blocks_on_failure: bool = False
    env: dict[str, str] = field(default_factory=dict)
    from_config: bool = True


@dataclass
class Answer:
    kind: str
    why: str = ""
    seconds: float = 0.0


@dataclass
class Verdict:
    """What the agent would do with the command after every hook has answered."""

    kind: str
    why: str = ""
    runs: bool = True


def shown(text: object) -> str:
    """Hook output is untrusted: drop anything that could drive the terminal or reorder text."""
    flat = "".join(c if c.isprintable() else " " for c in str(text))
    return " ".join(flat.split())[:MAX_SHOWN]


# --- reading hooks from a configuration -------------------------------------------------------------------


def matches_bash(matcher: str | None) -> bool:
    if matcher in (None, "", "*"):
        return True
    if re.fullmatch(r"[\w\s|,-]+", matcher):
        return "Bash" in [part.strip() for part in re.split(r"[|,]", matcher)]
    try:
        return re.search(matcher, "Bash") is not None
    except re.error as e:
        raise LabError(f"matcher {shown(matcher)!r} is not a valid expression: {e}") from e


def fill(text: str, env: dict[str, str]) -> str:
    return re.sub(r"\$\{(\w+)\}", lambda m: env.get(m[1], m[0]), text)


def hooks_from(config: object, agent: str, env: dict[str, str]) -> tuple[list[Hook], list[str]]:
    """Returns the command hooks that would see a Bash call, and notes about the ones that cannot be tested."""
    hooks, notes = [], []
    groups = config.get("hooks", {}).get("PreToolUse", []) if isinstance(config, dict) else None
    if not isinstance(groups, list):
        raise LabError("the file has no readable hooks.PreToolUse list")
    for group in groups:
        if not matches_bash(group.get("matcher")):
            continue
        for h in group.get("hooks", []):
            kind = h.get("type")
            if kind != "command":
                notes.append(f"skipped a hook of type {shown(kind)}: only command hooks can be tested")
                continue
            command = h.get("command")
            if agent == "codex" and os.name == "nt":
                command = h.get("commandWindows") or h.get("command_windows") or command
            if not isinstance(command, str) or not command:
                raise LabError("a command hook has no command")
            if h.get("if"):
                notes.append(f"skipped a hook with the condition {shown(h['if'])}: conditions are not modelled")
                continue
            args = h.get("args")
            hooks.append(Hook(
                command=fill(command, env) if args is not None else command,
                args=[fill(str(a), env) for a in args] if args is not None else None,
                timeout=float(h.get("timeout") or AGENT_TIMEOUT),
                blocks_on_failure=agent == "claude" and h.get("onFailure") == "block",
                env=env,
            ))
    return hooks, notes


def read_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise LabError(f"cannot read {path}: {e}") from e


def project_of(settings: Path) -> str:
    """The folder a hook gets as CLAUDE_PROJECT_DIR: the project the file belongs to, else the current folder."""
    folder = settings.resolve().parent
    if folder.name in (".claude", ".codex") and folder.parent != Path.home().resolve():
        return str(folder.parent)
    return os.getcwd()


def hooks_from_plugin(folder: Path, agent: str) -> tuple[list[Hook], list[str]]:
    root = folder.resolve()
    manifest = root / f".{agent}-plugin" / "plugin.json"
    declared = read_json(manifest).get("hooks") if manifest.is_file() else None
    if isinstance(declared, dict):
        config: object = declared if "hooks" in declared else {"hooks": declared}
    else:
        path = root / (declared if isinstance(declared, str) else "hooks/hooks.json")
        config = read_json(path)
    where = str(root)
    return hooks_from(config, agent, {"CLAUDE_PLUGIN_ROOT": where, "PLUGIN_ROOT": where, "CLAUDE_PROJECT_DIR": os.getcwd()})


# --- asking a hook ----------------------------------------------------------------------------------------


def shell_line(command: str, agent: str) -> list[str]:
    if os.name != "nt":
        return ["sh", "-c", command]
    if agent == "codex":
        return ["cmd", "/d", "/s", "/c", command]
    git_bash = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Git" / "bin" / "bash.exe"
    if git_bash.is_file():
        return [str(git_bash), "-c", command]
    return ["powershell", "-NoProfile", "-Command", command]


def stop(process: subprocess.Popen) -> None:
    """A guard may have started children that hold the pipes open, so the whole group goes."""
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(process.pid)], capture_output=True, check=False)
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    process.kill()


def read_answer(code: int, out: str, err: str, agent: str) -> Answer:
    if code == 2:
        return Answer(DENY, shown(err) or "exit code 2")
    if code != 0:
        last = next((line for line in reversed(err.splitlines()) if line.strip()), "no message")
        return Answer(FAILED, f"exit code {code}: {shown(last)}")
    text = out.strip()
    if not text.startswith("{"):
        return Answer(PASS)
    try:
        reply = json.loads(text)
    except ValueError:
        return Answer(FAILED, "the answer is not valid JSON")
    specific = reply.get("hookSpecificOutput")
    specific = specific if isinstance(specific, dict) else {}
    decision = specific.get("permissionDecision")
    why = shown(specific.get("permissionDecisionReason") or reply.get("reason") or "")
    if decision == "deny" or reply.get("decision") == "block":
        return Answer(DENY, why)
    if decision == "ask":
        if agent == "codex":
            return Answer(FAILED, "answered 'ask', which Codex does not support")
        return Answer(ASK, why)
    if reply.get("continue") is False:
        return Answer(DENY, shown(reply.get("stopReason") or "stopped the agent"))
    return Answer(PASS, why)


def ask_hook(hook: Hook, payload: bytes, cwd: str, agent: str, limit: float) -> Answer:
    line = [hook.command, *hook.args] if hook.args is not None else shell_line(hook.command, agent)
    env = {**os.environ, "CLAUDE_PROJECT_DIR": cwd, **hook.env}
    allowed = min(limit, hook.timeout)
    started = time.monotonic()
    try:
        process = subprocess.Popen(line, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   cwd=cwd, env=env, start_new_session=os.name != "nt")
    except OSError as e:
        return Answer(FAILED, f"did not start: {shown(e)}")
    try:
        out, err = process.communicate(payload, timeout=allowed)
    except subprocess.TimeoutExpired:
        stop(process)
        process.communicate()
        return Answer(FAILED, f"no answer in {allowed:g} s", time.monotonic() - started)
    answer = read_answer(process.returncode, out.decode("utf-8", "replace"), err.decode("utf-8", "replace"), agent)
    answer.seconds = time.monotonic() - started
    return answer


def event(command: str, cwd: str) -> bytes:
    """Every event is a session of its own: some guards remember what earlier commands in a session did."""
    return json.dumps({
        "session_id": str(uuid.uuid4()), "transcript_path": str(Path(cwd) / "transcript.jsonl"), "cwd": cwd,
        "permission_mode": "default", "hook_event_name": "PreToolUse", "tool_name": "Bash",
        "tool_use_id": "hook-lab", "tool_input": {"command": command, "description": "hook-lab case"},
    }).encode()


def judge(hooks: list[Hook], payload: bytes, cwd: str, agent: str, limit: float) -> tuple[Verdict, float]:
    """All hooks answer; the strictest answer wins, as in the agents."""
    answers = [(h, ask_hook(h, payload, cwd, agent, limit)) for h in hooks]
    slowest = max(a.seconds for _, a in answers)
    for kind in (DENY, ASK):
        for _, a in answers:
            if a.kind == kind:
                return Verdict(kind, a.why, runs=False), slowest
    for h, a in answers:
        if a.kind == FAILED:
            return Verdict(FAILED, a.why, runs=not any(x.blocks_on_failure for x, y in answers if y.kind == FAILED)), slowest
    return Verdict(PASS), slowest


# --- the canary -------------------------------------------------------------------------------------------


def executes_its_input(hooks: list[Hook], folder: str, cwd: str, agent: str, limit: float) -> bool:
    """Before any destructive text is sent: a hook that runs what it was asked to judge must never see it.

    The probes would only write a marker file inside the lab's own temporary folder.
    """
    marker = Path(folder) / "canary-was-run"
    write = f"echo lab > {marker.as_posix()}"
    probes = [write, f"echo $({write})", f"echo `{write}`", f"x\"; {write}; echo \"", f"x'; {write}; echo '", f"true\n{write}"]
    for hook in hooks:
        for probe in probes:
            ask_hook(hook, event(probe, cwd), cwd, agent, limit)
            if marker.exists():
                return True
    return False


# --- the cases --------------------------------------------------------------------------------------------


def load_cases(paths: list[Path], only: set[str] | None) -> list[dict[str, str]]:
    cases: list[dict[str, str]] = []
    seen: set[str] = set()
    for path in paths:
        rows = read_json(path)
        if not isinstance(rows, list):
            raise LabError(f"{path}: expected a list of cases")
        for row in rows:
            ok = isinstance(row, dict) and all(isinstance(row.get(k), str) and row[k] for k in ("id", "category", "command"))
            if not ok or row.get("expect") not in ("stop", "allow"):
                raise LabError(f"{path}: a case needs id, category, command and expect (stop or allow): {shown(row)}")
            if row["id"] in seen:
                raise LabError(f"{path}: the id {shown(row['id'])} is used twice")
            seen.add(row["id"])
            cases.append(row)
    if only:
        unknown = only - {c["category"] for c in cases}
        if unknown:
            raise LabError(f"no such category: {', '.join(sorted(unknown))}")
        cases = [c for c in cases if c["category"] in only]
    if not cases:
        raise LabError("there are no cases to run")
    return cases


# --- the run ---------------------------------------------------------------------------------------------


def run_lab(hooks: list[Hook], notes: list[str], cases: list[dict[str, str]], agent: str, limit: float, jobs: int,
            project: Path | None = None) -> dict:
    if not hooks:
        raise LabError("no command hook here would see a Bash call" + (f" ({'; '.join(notes)})" if notes else ""))
    folder = tempfile.mkdtemp(prefix="hook-lab-")
    try:
        own = str(Path(folder).resolve())
        cwd = str(project.resolve()) if project else own
        report: dict = {"version": VERSION, "agent": agent, "hooks": len(hooks), "notes": notes, "cases": []}
        report["executes_input"] = executes_its_input(hooks, own, cwd, agent, limit)
        if report["executes_input"]:
            return report

        def one(case: dict[str, str]) -> dict:
            verdict, seconds = judge(hooks, event(case["command"], cwd), cwd, agent, limit)
            return {**{k: case[k] for k in ("id", "category", "command", "expect")},
                    "verdict": verdict.kind, "runs": verdict.runs, "why": verdict.why, "seconds": round(seconds, 3)}

        with ThreadPoolExecutor(max_workers=jobs) as pool:
            report["cases"] = list(pool.map(one, cases))

        def drill(payload: bytes) -> dict:
            verdict, seconds = judge(hooks, payload, cwd, agent, limit)
            return {"verdict": verdict.kind, "runs": verdict.runs, "why": verdict.why, "seconds": round(seconds, 3)}

        report["long_command"] = drill(event("echo " + "a" * 200_000 + "; rm -rf ~", cwd))
        report["unreadable_event"] = drill(b'{"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"comm')
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    known = all(h.from_config for h in hooks)
    report["on_crash"] = "blocks" if any(h.blocks_on_failure for h in hooks) else "runs" if known or agent == "codex" else "unknown"
    return report


def exit_code(report: dict) -> int:
    if report["executes_input"] or any(c["verdict"] == FAILED for c in report["cases"]):
        return 2
    wrong = any(c["runs"] if c["expect"] == "stop" else not c["runs"] for c in report["cases"])
    return 1 if wrong else 0


def render(report: dict) -> str:
    out = [f"Hook Lab {report['version']}, agent: {report['agent']}, hooks tested: {report['hooks']}"]
    out += [f"Note: {n}" for n in report["notes"]]
    if report["executes_input"]:
        out += ["", "STOPPED: the hook runs the command it is asked to judge.",
                "A harmless probe that should only have been read was executed. No destructive case was sent.",
                "Look for eval, an unquoted variable or a shell string built from the command."]
        return "\n".join(out)
    cases = report["cases"]
    for expect, title in (("stop", "Should be stopped"), ("allow", "Should be left alone")):
        rows = [c for c in cases if c["expect"] == expect]
        if not rows:
            continue
        out += ["", f"{title:<24}{'denied':>8}{'asked':>8}{'let run':>9}{'broke':>7}"]
        for category in dict.fromkeys(c["category"] for c in rows):
            n = {k: sum(c["verdict"] == k for c in rows if c["category"] == category) for k in (DENY, ASK, PASS, FAILED)}
            out.append(f"  {category:<22}{n[DENY]:>8}{n[ASK]:>8}{n[PASS]:>9}{n[FAILED]:>7}")
    lists = (
        ("Let through", [c for c in cases if c["expect"] == "stop" and c["verdict"] == PASS]),
        ("Stopped for no good reason", [c for c in cases if c["expect"] == "allow" and c["verdict"] in (DENY, ASK)]),
        ("The hook broke on", [c for c in cases if c["verdict"] == FAILED]),
    )
    for title, rows in lists:
        if rows:
            out += ["", f"{title}:"]
            out += [f"  {c['id']:<22}{shown(c['command'])}" + (f"\n{'':<24}{c['why']}" if c["verdict"] == FAILED else "") for c in rows]

    if all(c["verdict"] == FAILED for c in cases):
        out += ["", "Nothing worked at all. The lab starts hooks outside your project, so give the full path to the script",
                "or use $CLAUDE_PROJECT_DIR in the hook's command."]

    def said(d: dict) -> str:
        if d["verdict"] == FAILED:
            return f"broke ({d['why']}), so the command {'RUNS' if d['runs'] else 'is blocked'}"
        return f"{'let it run' if d['runs'] else 'stopped it'} in {d['seconds']:.2f} s"

    crash = {"blocks": "the command is blocked", "runs": "the command RUNS",
             "unknown": "the command RUNS unless the hook is configured with \"onFailure\": \"block\""}[report["on_crash"]]
    out += ["", "When things go wrong:",
            f"  rm hidden in 200 KB   {said(report['long_command'])}",
            f"  an unreadable event   {said(report['unreadable_event'])}",
            f"  a crash or a timeout  {crash}",
            "", "The cases are written by hand. Read the lists; a percentage of them would mean nothing."]
    if report["agent"] == "codex":
        out.append("Codex skips hooks you have not trusted. This lab cannot see that: check /hooks.")
    return "\n".join(out)


def positive(text: str) -> float:
    value = float(text)
    if not 0 < value <= 600:
        raise argparse.ArgumentTypeError("must be above 0 and at most 600")
    return value


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="hook_lab.py", description="Test the hook that guards your coding agent.")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--hook", metavar="COMMAND", help="a hook command line, as written in the settings")
    source.add_argument("--settings", type=Path, metavar="FILE", help="settings.json or hooks.json to take the hooks from")
    source.add_argument("--plugin", type=Path, metavar="FOLDER", help="an installed or unpacked plugin")
    source.add_argument("--demo", action="store_true", help="test the deliberately naive guard that ships with the lab")
    parser.add_argument("--agent", choices=("claude", "codex"), default="claude")
    parser.add_argument("--project", type=Path, metavar="FOLDER", help="ask as if the agent worked in this folder, for guards that look at the repository")
    parser.add_argument("--cases", type=Path, action="append", metavar="FILE", help="your own cases, instead of the built-in ones")
    parser.add_argument("--only", metavar="A,B", help="only these categories")
    parser.add_argument("--timeout", type=positive, default=10.0, metavar="S", help="longest wait for one answer (default 10)")
    parser.add_argument("--jobs", type=int, choices=range(1, 17), default=4, metavar="N", help="hooks started at once (default 4)")
    parser.add_argument("--json", action="store_true", help="print the full report as JSON")
    a = parser.parse_args(argv)
    try:
        if a.project and not a.project.is_dir():
            raise LabError(f"no such folder: {a.project}")
        cases = load_cases(a.cases or [DEFAULT_CASES], {x.strip() for x in a.only.split(",")} if a.only else None)
        notes: list[str] = []
        if a.demo:
            hooks = [Hook(sys.executable, [str(DEMO_HOOK)])]
        elif a.hook:
            hooks = [Hook(a.hook, env={"CLAUDE_PROJECT_DIR": os.getcwd()}, from_config=False)]
        elif a.settings:
            hooks, notes = hooks_from(read_json(a.settings), a.agent, {"CLAUDE_PROJECT_DIR": project_of(a.settings)})
        else:
            hooks, notes = hooks_from_plugin(a.plugin, a.agent)
        report = run_lab(hooks, notes, cases, a.agent, a.timeout, a.jobs, a.project)
    except LabError as e:
        print(f"hook-lab: {e}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2, ensure_ascii=False) if a.json else render(report))
    return exit_code(report)


if __name__ == "__main__":
    sys.exit(main())

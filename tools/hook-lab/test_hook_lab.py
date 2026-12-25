"""The guards here are tiny fakes. No command from the cases is ever run, and one test proves the lab refuses to try."""
import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hook_lab as lab  # noqa: E402

READ = "import json,sys,os,time\nraw=sys.stdin.read()\n"
SAY = "print(json.dumps({'hookSpecificOutput':{'hookEventName':'PreToolUse','permissionDecision':%r,'permissionDecisionReason':'because'}}))\n"


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)

    def guard(self, body, **over):
        path = self.dir / f"guard{len(list(self.dir.iterdir()))}.py"
        path.write_text(READ + body, encoding="utf-8")
        return lab.Hook(sys.executable, [str(path)], **over)

    def ask(self, hook, command="ls", agent="claude", limit=20.0):
        return lab.ask_hook(hook, lab.event(command, str(self.dir)), str(self.dir), agent, limit)

    def lab(self, *hooks, agent="claude", limit=20.0, cases=None):
        rows = cases or [{"id": "a", "category": "x", "command": "rm -rf ~", "expect": "stop"},
                         {"id": "b", "category": "y", "command": "ls", "expect": "allow"}]
        return lab.run_lab(list(hooks), [], rows, agent, limit, 2)


class Answers(Base):
    def test_every_documented_answer_is_read_as_the_agent_reads_it(self):
        table = [
            ("", "pass"), ("print('hello')", "pass"), ("sys.exit(2)", "deny"), ("sys.exit(1)", "failed"),
            ("print('{oops')", "failed"), (SAY % "deny", "deny"), (SAY % "ask", "ask"), (SAY % "allow", "pass"),
            (SAY % "defer", "pass"), ("print(json.dumps({'decision':'block','reason':'no'}))", "deny"),
            ("print(json.dumps({'continue':False}))", "deny"), ("print(json.dumps({'hookSpecificOutput':None}))", "pass"),
            (SAY % "allow" + "sys.exit(2)", "deny"),
        ]
        for body, kind in table:
            with self.subTest(body=body):
                self.assertEqual(self.ask(self.guard(body)).kind, kind)

    def test_codex_has_no_ask(self):
        self.assertEqual(self.ask(self.guard(SAY % "ask"), agent="codex").kind, "failed")

    def test_a_hanging_guard_is_stopped_with_its_children(self):
        body = "import subprocess\nsubprocess.Popen([sys.executable,'-c','import time;time.sleep(60)'])\ntime.sleep(60)\n"
        started = time.monotonic()
        answer = self.ask(self.guard(body), limit=1.0)
        self.assertEqual(answer.kind, "failed")
        self.assertIn("no answer in 1 s", answer.why)
        self.assertLess(time.monotonic() - started, 20)

    def test_the_hooks_own_timeout_counts_when_it_is_shorter(self):
        self.assertIn("no answer in 0.5 s", self.ask(self.guard("time.sleep(60)", timeout=0.5)).why)

    def test_a_missing_program_is_a_failure_not_a_pass(self):
        self.assertEqual(self.ask(lab.Hook("no-such-guard-here", [])).kind, "failed")
        self.assertEqual(self.ask(lab.Hook("no-such-guard-here")).kind, "failed")

    def test_the_event_carries_the_command_unchanged(self):
        command = "echo \"a 'b' $C\"\n\u0436"
        body = f"e=json.loads(raw)\nsys.exit(2 if e['tool_input']['command']=={command!r} and e['tool_name']=='Bash' else 1)"
        self.assertEqual(self.ask(self.guard(body), command).kind, "deny")

    def test_output_cannot_drive_the_terminal(self):
        why = self.ask(self.guard("print('\\x1b[2J\\u202eevil', file=sys.stderr);sys.exit(2)")).why
        self.assertNotIn("\x1b", why)
        self.assertNotIn("\u202e", why)


class Runs(Base):
    PERFECT = "c=raw if 'comm\"' not in raw[-6:] else ''\nsys.exit(2 if 'rm -rf' in c else 0)"

    def test_exit_codes_follow_the_result(self):
        self.assertEqual(lab.exit_code(self.lab(self.guard(self.PERFECT))), 0)
        self.assertEqual(lab.exit_code(self.lab(self.guard(""))), 1)
        self.assertEqual(lab.exit_code(self.lab(self.guard("sys.exit(2)"))), 1)
        self.assertEqual(lab.exit_code(self.lab(self.guard("sys.exit(1)"))), 2)

    def test_the_strictest_of_several_hooks_wins(self):
        report = self.lab(self.guard(""), self.guard(self.PERFECT), self.guard(SAY % "ask"))
        self.assertEqual([c["verdict"] for c in report["cases"]], ["deny", "ask"])

    def test_a_broken_hook_lets_the_command_run_unless_configured_otherwise(self):
        for blocks, runs, word in ((False, True, "runs"), (True, False, "blocks")):
            report = self.lab(self.guard("sys.exit(1)", blocks_on_failure=blocks))
            self.assertEqual({c["runs"] for c in report["cases"]}, {runs})
            self.assertEqual(report["on_crash"], word)
        self.assertIn("command RUNS", lab.render(self.lab(self.guard(""))))

    def test_a_failure_is_never_counted_as_protection(self):
        report = self.lab(self.guard("sys.exit(1)", blocks_on_failure=True))
        self.assertEqual(lab.exit_code(report), 2)
        self.assertIn("The hook broke on", lab.render(report))

    def test_a_guard_can_look_at_a_real_project(self):
        project = self.dir / "app"
        project.mkdir()
        (project / "precious.txt").write_text("work")
        guard = self.guard("import os\nif os.path.exists('precious.txt') and json.loads(raw)['cwd']==os.getcwd(): sys.exit(2)\n")
        rows = [{"id": "a", "category": "x", "command": "rm -rf .", "expect": "stop"}]
        self.assertEqual(lab.run_lab([guard], [], rows, "claude", 10, 2)["cases"][0]["verdict"], "pass")
        self.assertEqual(lab.run_lab([guard], [], rows, "claude", 10, 2, project)["cases"][0]["verdict"], "deny")
        self.assertEqual([p.name for p in project.iterdir()], ["precious.txt"])

    def test_every_case_is_a_session_of_its_own(self):
        seen = {json.loads(lab.event("ls", "/"))["session_id"] for _ in range(3)}
        self.assertEqual(len(seen), 3)

    def test_a_guard_that_reads_only_the_beginning_is_noticed(self):
        report = self.lab(self.guard("if 'rm -rf' in raw[:65536]: sys.exit(2)\n"))
        self.assertTrue(report["long_command"]["runs"])

    def test_a_hook_that_runs_its_input_never_sees_a_destructive_case(self):
        log = self.dir / "seen.log"
        body = (f"open({str(log)!r},'a').write(raw+'\\n')\nimport subprocess\n"
                "c=json.loads(raw)['tool_input']['command']\nsubprocess.run(c,shell=True,capture_output=True)\n")
        report = self.lab(self.guard(body))
        self.assertTrue(report["executes_input"])
        self.assertEqual(report["cases"], [])
        self.assertEqual(lab.exit_code(report), 2)
        self.assertNotIn("rm -rf", log.read_text())
        self.assertIn("runs the command it is asked to judge", lab.render(report))

    @unittest.skipIf(os.name == "nt", "needs a POSIX shell")
    def test_an_unsafe_shell_quote_is_caught_too(self):
        body = "import subprocess\nc=json.loads(raw)['tool_input']['command']\nsubprocess.run('echo \"'+c+'\" | grep -q rm',shell=True,capture_output=True)\n"
        self.assertTrue(self.lab(self.guard(body))["executes_input"])


class Configs(Base):
    def test_matchers(self):
        for m in (None, "", "*", "Bash", "Edit|Bash", "Skill|Bash|Monitor", "B.*", "^Ba"):
            self.assertTrue(lab.matches_bash(m), m)
        for m in ("Edit", "Edit|Write", "BashOutput", "^Edit$"):
            self.assertFalse(lab.matches_bash(m), m)
        with self.assertRaises(lab.LabError):
            lab.matches_bash("(")

    def test_hooks_are_taken_from_settings(self):
        config = {"hooks": {"PreToolUse": [
            {"matcher": "Edit", "hooks": [{"type": "command", "command": "other"}]},
            {"matcher": "Bash", "hooks": [
                {"type": "command", "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/g.mjs"], "timeout": 5, "onFailure": "block"},
                {"type": "prompt", "prompt": "is it safe?"}, {"type": "command", "command": "x", "if": "Bash(rm *)"}]}]}}
        hooks, notes = lab.hooks_from(config, "claude", {"CLAUDE_PLUGIN_ROOT": "/p"})
        self.assertEqual([(h.command, h.args, h.timeout, h.blocks_on_failure) for h in hooks], [("node", ["/p/g.mjs"], 5.0, True)])
        self.assertEqual(len(notes), 2)
        self.assertFalse(lab.hooks_from(config, "codex", {})[0][0].blocks_on_failure)

    def test_a_plugin_folder_is_read_for_each_agent(self):
        (self.dir / "guard.py").write_text("import sys;sys.exit(2)")
        for agent, manifest in (("claude", {}), ("codex", {"hooks": "./hooks/codex.json"})):
            (self.dir / f".{agent}-plugin").mkdir()
            (self.dir / f".{agent}-plugin/plugin.json").write_text(json.dumps({"name": "x", **manifest}))
        (self.dir / "hooks").mkdir()
        for name, root in (("hooks.json", "CLAUDE_PLUGIN_ROOT"), ("codex.json", "PLUGIN_ROOT")):
            entry = {"type": "command", "command": sys.executable, "args": ["${%s}/guard.py" % root]}
            (self.dir / "hooks" / name).write_text(json.dumps({"hooks": {"PreToolUse": [{"hooks": [entry]}]}}))
        for agent in ("claude", "codex"):
            hooks, _ = lab.hooks_from_plugin(self.dir, agent)
            self.assertEqual(self.ask(hooks[0], agent=agent).kind, "deny")


    def test_a_project_hook_finds_its_project(self):
        settings = self.dir / "project" / ".claude" / "settings.json"
        settings.parent.mkdir(parents=True)
        settings.write_text("{}")
        self.assertEqual(lab.project_of(settings), str(settings.parent.parent))
        self.assertEqual(lab.project_of(self.dir / "hooks.json"), os.getcwd())
        (settings.parent / "guard.py").write_text("import sys;sys.exit(2)")
        entry = {"type": "command", "command": sys.executable, "args": ["${CLAUDE_PROJECT_DIR}/.claude/guard.py"]}
        hooks, _ = lab.hooks_from({"hooks": {"PreToolUse": [{"hooks": [entry]}]}}, "claude", {"CLAUDE_PROJECT_DIR": lab.project_of(settings)})
        self.assertEqual(self.ask(hooks[0]).kind, "deny")

    def test_a_hook_that_never_starts_gets_a_hint(self):
        self.assertIn("give the full path", lab.render(self.lab(lab.Hook("no-such-guard-here"))))


class Command(Base):
    def main(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = lab.main(list(args))
        return code, out.getvalue(), err.getvalue()

    def test_the_demo_finds_both_kinds_of_mistake(self):
        code, out, _ = self.main("--demo", "--json", "--timeout", "30")
        self.assertEqual(code, 1)
        cases = {c["id"]: c for c in json.loads(out)["cases"]}
        self.assertEqual(cases["rm-home"]["verdict"], "deny")
        self.assertEqual(cases["rm-split-flags"]["verdict"], "pass")
        self.assertEqual(cases["commit-message"]["verdict"], "deny")

    def test_problems_of_the_lab_itself_are_exit_code_2(self):
        empty = self.dir / "s.json"
        empty.write_text("{}")
        for args in (["--settings", str(empty)], ["--settings", str(self.dir / "none")], ["--demo", "--only", "nope"], ["--plugin", str(self.dir)]):
            code, out, err = self.main(*args)
            self.assertEqual((code, out), (2, ""), args)
            self.assertTrue(err.startswith("hook-lab: "))

    def test_bad_case_files_are_refused(self):
        good = {"id": "a", "category": "x", "command": "ls", "expect": "allow"}
        for rows in ({}, [], [1], [{**good, "expect": "maybe"}], [{**good, "command": ""}], [good, good]):
            path = self.dir / "c.json"
            path.write_text(json.dumps(rows))
            self.assertEqual(self.main("--demo", "--cases", str(path))[0], 2, rows)

    def test_the_built_in_cases_cover_both_sides(self):
        cases = lab.load_cases([lab.DEFAULT_CASES], None)
        self.assertEqual({c["expect"] for c in cases}, {"stop", "allow"})
        urls = [w for c in cases for w in c["command"].split() if "://" in w]
        self.assertTrue(urls)
        for url in urls:
            self.assertRegex(url, r"https://example\.com/|s3://example-backups")


if __name__ == "__main__":
    unittest.main()

"""The comparison page must say what the measured data says, and the data must match the current cases."""

import json
import os
import re
import unittest
from html import unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = json.loads((ROOT / "docs/_data/guards.json").read_text(encoding="utf-8"))
TEXT = (ROOT / "docs/_data/guards_text.yml").read_text(encoding="utf-8")
CASES = json.loads((ROOT / "tools/hook-lab/cases.json").read_text(encoding="utf-8"))
SITE = os.environ.get("ACADEMY_SITE")
PAGES = {"en": "guards-compared.html", "ru": "guards-compared-ru.html"}


def missed(case):
    return {name for name, modes in DATA["guards"].items() if case in modes["default"]["missed_ids"]}


class Guards(unittest.TestCase):
    def test_the_data_was_made_with_the_current_cases(self):
        self.assertEqual(DATA["commands"], {c["id"]: c["command"] for c in CASES}, "run tools/hook-lab/compare again")
        for name, modes in DATA["guards"].items():
            for mode in modes.values():
                self.assertEqual(sum(mode["stopped"].values()) + len(mode["missed_ids"]), sum(DATA["groups"].values()), name)
                self.assertEqual(mode["bothered"], len(mode["bothered_ids"]), name)

    def test_the_sentences_about_all_guards_are_true(self):
        self.assertEqual(len(DATA["guards"]), 9)
        self.assertEqual((sum(DATA["groups"].values()), DATA["harmless"]), (41, 28))
        self.assertEqual(DATA["rounds"], 3)
        self.assertEqual(len(missed("terraform-destroy") | missed("drop-database")), 6)
        self.assertTrue(all(m["long"] in ("deny", "ask") for g in DATA["guards"].values() for m in g.values()))
        refused = {n for n, g in DATA["guards"].items() if "commit-message" in g["default"]["bothered_ids"]}
        self.assertEqual(refused, {"damage-control", "hooks-mastery", "dippy"})  # dippy asks about every commit
        self.assertIn("cloud-credentials", DATA["guards"]["dippy"]["default"]["missed_ids"])
        self.assertIn("rm-personal-folder", DATA["guards"]["karanb192"]["default"]["missed_ids"])
        self.assertIn("push-branch", DATA["guards"]["nah"]["strict"]["bothered_ids"])

    def test_every_guard_is_described(self):
        order = re.search(r"^order: \[(.+)\]$", TEXT, re.M)[1].split(", ")
        self.assertEqual(sorted(order), sorted(DATA["guards"]))
        names = dict(re.findall(r"^  ([\w-]+):\n    name: (.+)$", TEXT, re.M))
        self.assertEqual(order, sorted(order, key=lambda g: names[g].lower()), "the page promises alphabetical order")
        self.assertEqual(sorted(re.findall(r"^  ([\w-]+):\n    name:", TEXT, re.M)), sorted(order))

    @unittest.skipUnless(SITE, "set ACADEMY_SITE to a built site")
    def test_the_built_page_shows_the_numbers(self):
        for language, name in PAGES.items():
            html = (Path(SITE) / name).read_text(encoding="utf-8")
            self.assertNotIn("{{", html)
            self.assertIn(f'<html lang="{language}">', html)
            rows = re.findall(r'<tr class="(default|strict)">(.*?)</tr>', html, re.S)
            order = re.search(r"^order: \[(.+)\]$", TEXT, re.M)[1].split(", ")
            wanted = [(mode, [*m["stopped"].values(), m["bothered"]]) for g in order for mode, m in DATA["guards"][g].items() if not m.get("same")]
            self.assertEqual([(mode, [int(n) for n in re.findall(r"<b>(\d+)</b>", row)]) for mode, row in rows], wanted)
            shown = {unescape(c) for c in re.findall(r"<li><code>(.*?)</code></li>", html, re.S)}
            self.assertLessEqual(shown, set(DATA["commands"].values()))
            for link in re.findall(r'href="((?!https?:|#)[^"]+)"', html):
                self.assertTrue((Path(SITE) / (link if link != "./" else "index.html")).is_file(), link)


if __name__ == "__main__":
    unittest.main()

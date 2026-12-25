"""The course promises commands and results, so they must agree between languages and with the tools."""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COURSE = ROOT / "docs/academy"
LESSONS = sorted(p.name for p in (COURSE / "en/agent").glob("0*.md"))


def blocks(language, name, kind):
    text = (COURSE / language / "agent" / name).read_text(encoding="utf-8")
    return [re.sub(r"\s+#.*", "", b) for b in re.findall(rf"```{kind}\n(.*?)```", text, re.S)]


class Course(unittest.TestCase):
    def test_both_languages_give_the_same_commands(self):
        self.assertEqual(len(LESSONS), 6)
        for name in LESSONS:
            for kind in ("bash", "json", "text"):
                self.assertEqual(blocks("en", name, kind), blocks("ru", name, kind), name)

    def test_the_settings_are_valid(self):
        settings = json.loads(blocks("en", "03-lock-secrets.md", "json")[0])
        self.assertTrue(settings["sandbox"]["enabled"] and settings["sandbox"]["failIfUnavailable"])
        self.assertFalse(settings["sandbox"]["allowUnsandboxedCommands"])
        self.assertIn("Read(**/.env)", settings["permissions"]["deny"])

    def test_the_shown_report_is_the_measured_one(self):
        data = json.loads((ROOT / "docs/_data/guards.json").read_text(encoding="utf-8"))
        guard = data["guards"]["safety-net"]["default"]
        rows = re.findall(r"^  ([\w-]+) +(\d+) +(\d+) +(\d+) +(\d+)$", blocks("en", "04-guard.md", "text")[0], re.M)
        self.assertEqual({g: int(d) + int(a) for g, d, a, _, _ in rows}, guard["stopped"])
        self.assertEqual({g: int(d) + int(a) + int(r) for g, d, a, r, _ in rows}, data["groups"])
        self.assertLessEqual({"terraform-destroy", "drop-database"}, set(guard["missed_ids"]))
        for language in ("en", "ru"):
            self.assertIn(str(len(data["commands"])), (COURSE / language / "agent/04-guard.md").read_text(encoding="utf-8"))

    def test_the_times_add_up_to_an_hour(self):
        for language, word in (("en", "minutes"), ("ru", "минут")):
            index = (COURSE / language / "agent/index.md").read_text(encoding="utf-8")
            listed = [int(n) for n in re.findall(rf"\| (\d+)\s{word} \|", index)]
            stated = [int(re.search(rf"\*\* (\d+) {word}", (COURSE / language / "agent" / n).read_text(encoding="utf-8"))[1]) for n in LESSONS]
            self.assertEqual(listed, stated)
            self.assertEqual(sum(listed), 60)


if __name__ == "__main__":
    unittest.main()

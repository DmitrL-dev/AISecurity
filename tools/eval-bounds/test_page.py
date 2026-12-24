"""The browser page must give the same answers as rate_bounds.py, in both languages.

The page is docs/eval-bounds.html and docs/eval-bounds-ru.html. Its arithmetic lives in
docs/assets/rate-bounds.js, which this test runs in Node and compares with the Python version.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
DOCS = HERE.parents[1] / "docs"
sys.path.insert(0, str(HERE))

import rate_bounds  # noqa: E402

PAGES = {"en": DOCS / "eval-bounds.html", "ru": DOCS / "eval-bounds-ru.html"}
TRIALS = (1, 2, 3, 7, 14, 15, 16, 50, 299, 1000, 9_999, 100_000)
TAUS = (0.00001, 0.0005, 0.003, 0.01, 0.05, 0.1, 0.5, 0.99)

COMPUTE = """
import { claim, mcnemar } from %s;
import { readFileSync } from 'node:fs';
const { claims, pairs } = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify({
  claims: claims.map((input) => claim(...input)),
  pairs: pairs.map((input) => mcnemar(...input)),
}));
"""


class Page(HTMLParser):
    def __init__(self, path: Path) -> None:
        super().__init__(convert_charrefs=True)
        self.elements: list[tuple[str, dict[str, str | None]]] = []
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.elements.append((tag, dict(attrs)))

    def values(self, attribute: str) -> list[str]:
        return [attrs[attribute] or "" for _, attrs in self.elements if attribute in attrs]


def claim_inputs() -> list[tuple[int, int, float]]:
    inputs = []
    for trials in TRIALS:
        for events in sorted({0, 1, 2, trials // 100, trials // 3, trials - 1, trials}):
            if 0 <= events <= trials:
                inputs += [(events, trials, tau) for tau in TAUS]
    return inputs


class SameAnswers(unittest.TestCase):
    def test_browser_and_python_agree(self) -> None:
        node = shutil.which("node")
        if node is None:
            if os.environ.get("CI"):
                self.fail("Node is required in CI")
            self.skipTest("Node is not installed")
        claims = claim_inputs()
        pairs = [(a, b) for a in (0, 1, 3, 17, 131, 5000) for b in (0, 1, 3, 17, 131, 5000)]
        module = json.dumps((DOCS / "assets/rate-bounds.js").as_uri())
        done = subprocess.run(
            [node, "--input-type=module", "-e", COMPUTE % module],
            input=json.dumps({"claims": claims, "pairs": pairs}),
            capture_output=True, text=True, timeout=120, check=False,
        )
        self.assertEqual(done.returncode, 0, done.stderr)
        browser = json.loads(done.stdout)
        self.assertEqual(len(browser["claims"]), len(claims))
        self.assertEqual(len(browser["pairs"]), len(pairs))
        for given, page in zip(claims, browser["claims"]):
            with self.subTest(claim=given):
                expected = rate_bounds.claim(*given)
                self.assertEqual(page["verdict"], expected["verdict"])
                self.assertEqual(page["needed"], expected["trials_needed_with_no_event"])
                for name, key in (("upper", "upper_bound"), ("lower", "lower_bound")):
                    self.assertLessEqual(abs(page[name] - expected[key]), 1e-8 * expected[key] + 1e-15)
        for given, page in zip(pairs, browser["pairs"]):
            with self.subTest(pair=given):
                expected = rate_bounds.mcnemar_exact(*given)
                self.assertLessEqual(abs(page - expected), 1e-8 * expected)


class BothPages(unittest.TestCase):
    def setUp(self) -> None:
        self.pages = {lang: Page(path) for lang, path in PAGES.items()}

    def test_the_two_languages_have_the_same_structure(self) -> None:
        en, ru = self.pages["en"], self.pages["ru"]
        self.assertEqual([tag for tag, _ in en.elements], [tag for tag, _ in ru.elements])
        self.assertEqual(en.values("id"), ru.values("id"))
        self.assertEqual(en.values("data-example"), ru.values("data-example"))
        self.assertEqual(len(en.values("id")), len(set(en.values("id"))))
        for lang, page in self.pages.items():
            self.assertEqual(page.elements[0], ("html", {"lang": lang}))

    def test_the_script_finds_every_element_it_uses(self) -> None:
        script = (DOCS / "assets/eval-bounds.js").read_text(encoding="utf-8")
        used = set(re.findall(r"\$\('([a-z-]+)'\)", script))
        self.assertGreater(len(used), 15)
        self.assertLessEqual(used, set(self.pages["en"].values("id")))

    def test_nothing_is_loaded_from_elsewhere(self) -> None:
        for page in self.pages.values():
            for tag, attrs in page.elements:
                source = attrs.get("src") or (attrs.get("href") if tag == "link" else None)
                if source and attrs.get("rel") not in ("canonical", "alternate"):
                    self.assertEqual(urlsplit(source).netloc, "", source)
                    self.assertTrue((DOCS / urlsplit(source).path).is_file(), source)
        for name in ("eval-bounds.js", "rate-bounds.js", "eval-bounds.css"):
            text = (DOCS / "assets" / name).read_text(encoding="utf-8")
            self.assertNotRegex(text, r"fetch\(|XMLHttpRequest|sendBeacon|https?://|localStorage|cookie")

    def test_the_table_is_true(self) -> None:
        for lang, path in PAGES.items():
            source = path.read_text(encoding="utf-8")
            rows = re.findall(r'<tr><th scope="row">([^<]+)</th>((?:<td>[^<]+</td>)+)</tr>', source)
            self.assertEqual(len(rows), 5)
            for label, cells in rows:
                tau = float(re.sub(r"[^\d.]", "", label.replace(",", "."))) / 100
                sizes = [int(re.sub(r"\D", "", cell)) for cell in re.findall(r"<td>([^<]+)</td>", cells)]
                self.assertEqual(len(sizes), 3)
                for events, size in zip((0, 1, 3), sizes):
                    with self.subTest(lang=lang, tau=tau, events=events):
                        self.assertLess(rate_bounds.upper_bound(events, size), tau)
                        self.assertGreaterEqual(rate_bounds.upper_bound(events, size - 1), tau)


if __name__ == "__main__":
    unittest.main()

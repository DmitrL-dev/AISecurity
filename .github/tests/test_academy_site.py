"""The academy: every lesson is listed, titled, linked and readable on GitHub and on the site."""
import json
import os
import re
import shutil
import subprocess
import sys
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ACADEMY = ROOT / "docs/academy"
sys.path.insert(0, str(ROOT / ".github/scripts"))
import academy  # noqa: E402

SITE = os.environ.get("ACADEMY_SITE")  # a built site; CI sets it after running GitHub's own builder
LINK = re.compile(r"\]\(([^)\s]+)\)")


def prose(text):
    return re.sub(r"(?s)```.*?```", "", text)


def lesson_files():
    return [file for language in academy.LANGUAGES for file in (ACADEMY / language).rglob("*.md")]


def tracked(*paths):
    """Files Git knows, so a sparse checkout does not look like broken links."""
    out = subprocess.run(["git", "ls-tree", "-r", "--name-only", "HEAD", *paths], cwd=ROOT, capture_output=True, text=True)
    return set(out.stdout.split("\n"))


class Lessons(unittest.TestCase):
    def test_every_lesson_is_in_the_contents_once(self):
        listed = academy.lessons()
        self.assertEqual(len(listed), len({path for path, _ in listed}))
        for language in academy.LANGUAGES:
            files = {p.relative_to(ACADEMY / language).as_posix()[:-3] for p in (ACADEMY / language).rglob("*.md")}
            files = {name for name in files if name.split("/")[-1] != "index"}
            self.assertEqual(files, {path for path, titles in listed if titles[language]}, language)

    def test_titles_and_next_links_are_in_step(self):
        run = subprocess.run([sys.executable, str(ROOT / ".github/scripts/academy.py"), "--check"], capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)

    def test_local_links_lead_somewhere(self):
        known = tracked("docs")
        for file in lesson_files():
            for target in LINK.findall(prose(file.read_text(encoding="utf-8"))):
                if re.match(r"https?:|mailto:|#", target):
                    continue
                path = os.path.relpath(os.path.normpath(file.parent / target.split("#")[0]), ROOT)
                where = f"{file.relative_to(ROOT)}: {target}"
                self.assertTrue(path.startswith("docs/"), f"use a full address, the site has only docs/: {where}")
                self.assertTrue((ROOT / path).is_file() or path in known, where)

    def test_markup_survives_the_site(self):
        for file in lesson_files():
            text = file.read_text(encoding="utf-8")
            name = file.relative_to(ROOT)
            self.assertFalse(text.startswith("\ufeff"), f"byte order mark hides the heading: {name}")
            self.assertNotRegex(prose(text), r"(?m)^!!! ", f"write notes as > [!NOTE]: {name}")
            if "{{" in text or "{%" in text:
                self.assertIn(academy.RAW, text, f"run .github/scripts/academy.py: {name}")

    def test_english_lessons_are_in_english(self):
        for file in (ACADEMY / "en").rglob("*.md"):
            letters = len(re.findall("[а-яё]", file.read_text(encoding="utf-8"), re.I))
            self.assertLess(letters, 200, file.relative_to(ROOT))

    def test_the_front_page_starts_with_existing_lessons(self):
        text = (ROOT / "docs/_data/academy_text.yml").read_text(encoding="utf-8")
        listed = {path: titles for path, titles in academy.lessons()}
        starts = re.findall(r"^  - path: (\S+)$", text, re.M)
        self.assertEqual(len(starts), 5)
        for track in re.findall(r"^  - track: (\S+)$", text, re.M):
            self.assertTrue(any(path.startswith(track + "/") for path in listed), track)
            for language in academy.LANGUAGES:
                self.assertTrue((ACADEMY / language / track / "index.md").is_file(), track)
        for path in starts:
            self.assertTrue(all(listed[path].values()), path)


@unittest.skipUnless(shutil.which("node") or os.environ.get("CI"), "needs Node")
class Search(unittest.TestCase):
    def ask(self, query, lessons=None):
        lessons = lessons or [
            {"url": "a", "title": "Непрямая инъекция", "place": "Средний", "heads": "Скрытый текст¦Защита", "text": "письмо"},
            {"url": "b", "title": "MCP security", "place": "Agents", "heads": "Tool poisoning", "text": "a server returns text"},
            {"url": "c", "title": "Память агентов", "place": "Агенты", "heads": "Ещё раз", "text": "mcp упомянут вскользь"},
        ]
        module = (ROOT / "docs/assets/academy-search.js").read_text(encoding="utf-8")
        code = module + f"\nconsole.log(JSON.stringify(search({json.dumps(lessons)}, {json.dumps(query)})));"
        run = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, timeout=30)
        self.assertEqual(run.returncode, 0, run.stderr)
        return json.loads(run.stdout)

    def test_finds_by_title_heading_and_ending(self):
        self.assertEqual([hit["url"] for hit in self.ask("mcp")], ["b", "c"])
        for query in ("инъекции", "ИНЪЕКЦИЮ", "скрытого текста"):
            self.assertEqual([hit["url"] for hit in self.ask(query)], ["a"], query)
        self.assertEqual([hit["url"] for hit in self.ask("еще")], ["c"])
        self.assertEqual([hit["url"] for hit in self.ask("mcp письмо")], ["b"])  # one word, but it is in the title
        self.assertEqual([hit["url"] for hit in self.ask("память в агентах")], ["c"])
        self.assertEqual(self.ask("квантовый письмо"), [])
        self.assertEqual(self.ask("<b>"), [])


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.links, self.ids, self.h1, self.meta = [], set(), 0, {}
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        self.h1 += tag == "h1"
        if "id" in values:
            self.ids.add(values["id"])
        if tag == "meta" and "name" in values:
            self.meta[values["name"]] = values.get("content", "")
        for name in ("href", "src", "action", "data-index"):
            if values.get(name):
                self.links.append(values[name])


@unittest.skipUnless(SITE, "set ACADEMY_SITE to a built site")
class BuiltSite(unittest.TestCase):
    BASE = "/AISecurity/"

    @classmethod
    def setUpClass(cls):
        cls.site = Path(SITE)
        cls.pages = {p: Page(p.read_text(encoding="utf-8")) for language in academy.LANGUAGES
                     for p in (cls.site / "academy" / language).rglob("*.html")}

    def test_every_lesson_has_a_page(self):
        for path, titles in academy.lessons():
            for language in academy.LANGUAGES:
                if titles[language]:
                    self.assertIn(self.site / "academy" / language / f"{path}.html", self.pages)

    def test_pages_are_complete(self):
        descriptions = {}
        for file, page in self.pages.items():
            name = file.relative_to(self.site)
            text = file.read_text(encoding="utf-8")
            self.assertEqual(page.h1, 1, name)
            self.assertGreater(len(page.meta.get("description", "")), 40, name)
            self.assertNotRegex(text, r"\{% |Liquid error|\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]|<!-- next -->", name)
            descriptions.setdefault(page.meta["description"], []).append(str(name))
        self.assertEqual([names for names in descriptions.values() if len(names) > 1], [])

    def test_links_and_anchors_work(self):
        broken = []
        for file, page in self.pages.items():
            for link in page.links:
                target, _, anchor = link.partition("#")
                target = target.split("?")[0].replace("https://dmitrl-dev.github.io", "")
                if re.match(r"https?:|mailto:", target):
                    continue
                if not target:
                    goal = file
                elif target.startswith("/"):
                    goal = self.site / target.removeprefix(self.BASE) if target.startswith(self.BASE) else None
                else:
                    goal = Path(os.path.normpath(file.parent / target))
                if goal and goal.is_dir():
                    goal /= "index.html"
                if not goal or not goal.is_file():
                    broken.append(f"{file.relative_to(self.site)}: {link}")
                elif anchor and goal in self.pages and anchor not in self.pages[goal].ids:
                    broken.append(f"{file.relative_to(self.site)}: no anchor {link}")
        self.assertEqual(broken, [])

    def test_code_is_not_eaten(self):
        page = (self.site / "academy/en/beginner/06-testing.html").read_text(encoding="utf-8")
        self.assertIn("secrets.TEST_API", page)

    def test_search_index_and_sitemap(self):
        sitemap = (self.site / "sitemap.xml").read_text(encoding="utf-8")
        self.assertNotRegex(sitemap, r"/(rnd|superpowers|academy/labs|academy/README|_templates)")
        for language in academy.LANGUAGES:
            index = json.loads((self.site / f"assets/academy-search-{language}.json").read_text(encoding="utf-8"))
            expected = [path + ".html" for path, titles in academy.lessons() if titles[language]]
            self.assertEqual([lesson["url"] for lesson in index], expected)
            for lesson in index:
                self.assertGreater(len(lesson["text"]), 200, lesson["url"])
                self.assertTrue(lesson["heads"], lesson["url"])
                self.assertIn(f"/academy/{language}/{lesson['url']}</loc>", sitemap)


if __name__ == "__main__":
    unittest.main()

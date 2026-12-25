#!/usr/bin/env python3
"""Keep academy lessons in step with docs/_data/academy.yml.

The table of contents decides the title of a lesson and what comes next. This script writes both into the
Markdown files, so they are right on GitHub too. Standard library only.

    python3 .github/scripts/academy.py            write
    python3 .github/scripts/academy.py --check    only report files that are out of step
"""
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ACADEMY = ROOT / "docs/academy"
CONTENTS = ROOT / "docs/_data/academy.yml"
LANGUAGES = ("en", "ru")
NEXT = {"en": "Next", "ru": "Дальше"}
MARK = "<!-- next -->"  # the site shows its own links, so it drops everything from here on
RAW, END_RAW = "<!-- {% raw %} -->", "<!-- {% endraw %} -->"  # otherwise Jekyll eats {{ braces }} in code
LESSON = re.compile(r'^    - \{path: ([^,\s]+), en: (null|"[^"]*"), ru: (null|"[^"]*")(?:, checked: "\d{4}-\d\d-\d\d")?\}$')


def lessons():
    """Every lesson in reading order: path and its title in each language (None if not translated)."""
    found = []
    for line in CONTENTS.read_text(encoding="utf-8").splitlines():
        if "path:" not in line:
            continue
        match = LESSON.match(line)
        if not match:
            raise SystemExit(f"cannot read this line of {CONTENTS.name}: {line}")
        path, *titles = match.groups()
        found.append((path, {lang: None if t == "null" else t[1:-1] for lang, t in zip(LANGUAGES, titles)}))
    return found


def body(text):
    """A lesson without its heading and without anything this script adds."""
    text = text.lstrip("\ufeff").split(MARK)[0].replace(RAW, "").replace(END_RAW, "").strip()
    return re.sub(r"\A# .*\n*", "", text).strip()


def compose(text, language, path, title, following):
    text = body(text)
    parts = [f"# {title}", text]
    if "{{" in text or "{%" in text:
        parts = [RAW, *parts, END_RAW]
    if following:
        target, name = following
        link = os.path.relpath(target + ".md", os.path.dirname(path)).replace(os.sep, "/")
        parts += [MARK, "---", f"**{NEXT[language]}:** [{name}]({link})"]
    return "\n\n".join(parts) + "\n"


def main():
    check, stale = "--check" in sys.argv[1:], []
    for language in LANGUAGES:
        track = [(path, titles[language]) for path, titles in lessons() if titles[language]]
        for (path, title), following in zip(track, track[1:] + [None]):
            file = ACADEMY / language / f"{path}.md"
            old = file.read_text(encoding="utf-8")
            new = compose(old, language, path, title, following)
            if new != old:
                stale.append(file.relative_to(ROOT).as_posix())
                if not check:
                    file.write_text(new, encoding="utf-8")
    print(f"{len(stale)} {'out of step' if check else 'updated'}")
    if check and stale:
        print("\n".join(stale), "\nRun: python3 .github/scripts/academy.py")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

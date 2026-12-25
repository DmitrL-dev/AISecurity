# AISecurity Academy

Read it on the site, with a menu and search: **[in English](https://dmitrl-dev.github.io/AISecurity/academy/en/)** ·
**[на русском](https://dmitrl-dev.github.io/AISecurity/academy/ru/)**

| Folder | What is inside |
| --- | --- |
| [en](en/index.md), [ru](ru/index.md) | Lessons, labs and self-check questions |
| [labs](labs/README.md) | Programs for practice: a vulnerable agent and chatbots |
| [_templates](_templates/) | A starting point for a new lesson |

## Change or add a lesson

1. Edit or add the Markdown file in `en/` or `ru/`. Links to files outside `docs/` need a full address.
2. A new lesson also needs a line in [`docs/_data/academy.yml`](../_data/academy.yml). That file sets the title, the
   order and the menu. Put `null` as the title in a language that has no translation yet.
3. Run the script that writes titles and "next" links, then the tests:

```bash
python3 .github/scripts/academy.py
python3 -m unittest discover -s .github/tests -p 'test_academy_site.py'
```

GitHub Pages builds the site after a merge. CI builds it the same way for every pull request and follows all links.
Add `checked: "2026-12-23"` to a lesson in the contents only when its facts were really checked on that day: it
removes the note that says they were not.

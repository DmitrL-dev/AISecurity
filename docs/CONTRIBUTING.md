# Contributing to AISecurity

By participating you agree to the [Code of Conduct](../CODE_OF_CONDUCT.md). Vulnerabilities go through
[SECURITY.md](../SECURITY.md), not public issues.

## What helps most

| Contribution | Where |
| --- | --- |
| A dangerous skill pattern that skill-check misses, as a harmless mock-up | [`tools/skill-check/test`](../tools/skill-check/test) |
| A malicious file hash or string from published research, with a link to it | `BUILTIN` in [`threats.mjs`](../tools/skill-check/threats.mjs) |
| An honest skill or command that skill-check stops by mistake | [An issue](https://github.com/DmitrL-dev/AISecurity/issues) with the smallest example |
| A command that a guard should stop or leave alone | [`tools/hook-lab/cases.json`](../tools/hook-lab/cases.json) |
| A clearer lesson, a translation, an outdated fact | [How to change a lesson](academy/README.md#change-or-add-a-lesson) |
| A wrong number or a broken install step anywhere | An issue or a pull request |

Use synthetic examples only: no live malware, no real secrets, no customer prompts.

## Make a change

1. Fork the repository and create a branch.
2. Change one thing. Add a test that fails without the change.
3. Run the tests of the part you touched, from the root of the repository:

| Part | Needs | Tests |
| --- | --- | --- |
| skill-check | Node 20 or newer | `npm test --prefix tools/skill-check` |
| Hook Lab | Python 3 | `python3 -m unittest discover -s tools/hook-lab -p 'test_*.py'` |
| eval-bounds | Python 3, Node for the browser page | `python3 -m unittest discover -s tools/eval-bounds -p 'test_*.py'` |
| gomcp-memory | Go | `cd gomcp && go test ./cmd/gomcp-memory` |
| Academy, README, site | Python 3 | `python3 -m unittest discover -s .github/tests -p 'test_*.py'` |
| Guard Lab | Linux x86-64, Python 3.11 | [Its own instructions](../tools/guard-lab/README.md) |

4. Open a pull request and say how you checked it. Every number in the docs needs a source that others can repeat.

## Historical code

`sentinel-core`, `src`, `shield`, `immune`, `strike`, `micro-swarm` and `sentinel-sdk` are kept for study. New engines
and payloads are not accepted there. A fix for a wrong statement in their documentation is welcome.

## Questions

[Issues](https://github.com/DmitrL-dev/AISecurity/issues) · Telegram [@DmLabincev](https://t.me/DmLabincev) · chg@live.ru

# AISecurity

**Free, open tools to learn how AI applications get attacked, test a guard on your own data, and check what
a security test result can actually prove.** Academy in English and Russian.

Protecting a live application? **[Spectorn](https://spectorn.ai/)** is the maintained product from the same team.

![AISecurity — Understand the attack. Build the defense. Learn, inspect, evaluate.](docs/images/aisecurity-banner.webp)

[![CI](https://github.com/DmitrL-dev/AISecurity/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DmitrL-dev/AISecurity/actions/workflows/ci.yml?query=branch%3Amain)
[![eval-bounds](https://github.com/DmitrL-dev/AISecurity/actions/workflows/eval-bounds.yml/badge.svg?branch=main)](https://github.com/DmitrL-dev/AISecurity/actions/workflows/eval-bounds.yml?query=branch%3Amain)
[![License](https://img.shields.io/github/license/DmitrL-dev/AISecurity)](LICENSE)

## Start with what you need

| You want to | Start here | What it takes |
| --- | --- | --- |
| Understand prompt injection, RAG, agent and memory attacks | [Academy in English](https://dmitrl-dev.github.io/AISecurity/academy/en/) · [Академия на русском](https://dmitrl-dev.github.io/AISecurity/academy/ru/) | A browser |
| Decide whether an agent may act on content it retrieved | [60-second decision room](https://dmitrl-dev.github.io/AISecurity/agent-action-room.html) | One minute |
| Find dangerous skills already installed in your coding agent | [skill-check](tools/skill-check/README.md) | Node 20, no dependencies |
| Give your coding agent a memory that outlives the session | [gomcp-memory](gomcp/cmd/gomcp-memory/README.md) | One program, macOS, Linux or Windows |
| Know whether the hook guarding your agent works | [Hook Lab](tools/hook-lab/README.md) | One command, Python only |
| Protect your coding agent, step by step | [Course in English](https://dmitrl-dev.github.io/AISecurity/academy/en/agent/) · [курс на русском](https://dmitrl-dev.github.io/AISecurity/academy/ru/agent/) | One hour |
| Choose a guard for your coding agent | [Nine guards compared](https://dmitrl-dev.github.io/AISecurity/guards-compared.html) · [на русском](https://dmitrl-dev.github.io/AISecurity/guards-compared-ru.html) | A browser |
| Know whether «none of 50 attacks got through» proves anything | [Calculator in the browser](https://dmitrl-dev.github.io/AISecurity/eval-bounds.html) · [на русском](https://dmitrl-dev.github.io/AISecurity/eval-bounds-ru.html) | Three numbers, nothing to install |
| Measure a guard on your own labelled prompts | [Guard Lab](tools/guard-lab/README.md#install-linux-x86-64--python-311) | Linux x86-64, Python 3.11 |
| Protect a live application | [Spectorn](https://spectorn.ai/) | The maintained product |

## Try it now

```console
$ python3 tools/eval-bounds/rate_bounds.py claim 0 50 --tau 0.01
0/50 = 0.0000%; one-sided 95% bounds [0.0000%, 5.8155%]; tau 1.0000%: INCONCLUSIVE (with no event, 299 independent trials reach tau)
```

Fifty clean runs are compatible with a 5.8% bypass rate. Before anyone quotes «blocks 99%», ask how many
independent attacks stood behind it. [eval-bounds](tools/eval-bounds/README.md) gives the exact bound, the
sample size a claim needs, and a paired test for «did the fix help». The same numbers are
[in the browser](https://dmitrl-dev.github.io/AISecurity/eval-bounds.html), with a sentence ready for your report.

## New: check your coding agent

**What is installed in it?** In December 2026 thousands of malicious skills reached the skills.sh listings, and
the agent ran their script without asking. [skill-check](tools/skill-check/README.md) looks through the skills
already on your computer, notices files that change later, and as a plugin keeps a dangerous skill from starting.
The plugin also [notes risky actions](tools/skill-check/README.md#watch-what-the-agent-does), such as reading a private
key; for now it only watches and does not refuse them.

Its [threat list](tools/skill-check/README.md#threat-list-updates) is signed, rebuilt every day and refreshed by the
plugin itself. Without the plugin, update the list by hand, then check:

```bash
node tools/skill-check/skill-check.mjs update
node tools/skill-check/skill-check.mjs
```

**Does its guard work?** A hook against `rm -rf` may miss `rm -r -f`, block a commit message that only mentions
it, or let everything through when it crashes. [Hook Lab](tools/hook-lab/README.md) shows which, without running
a single command from its cases.

```bash
python3 tools/hook-lab/hook_lab.py --demo
```

## New: a memory for your coding agent

A new session does not know why the main branch is frozen or that you asked for short answers.
[gomcp-memory](gomcp/cmd/gomcp-memory/README.md) keeps such notes in one file on your computer and shares them
between Claude Code, Codex and other MCP clients. It refuses recognisable passwords and keys, and text the agent
read somewhere can't become a rule for every session. [На русском](gomcp/cmd/gomcp-memory/README.ru.md)

## Sentinel Lattice

[![An optical lattice lets a cyan beam pass while an amber beam stops at the mesh.](docs/images/sentinel-lattice.webp)](papers/sentinel-lattice/main.pdf)

**One extra email address changes the whole action.** A support agent can read a private ticket and email
its owner a summary. Just before sending, an outside mailbox appears on the CC line. The message is the
same. Who authorized the second copy?

Sentinel Lattice follows that decision to the mail adapter, where the system can still hold the message.
The paper shows how to check the data, the final recipients and the user's grant, then test what actually
reached a mailbox. A “blocked” entry in a log can’t settle that last question.

**[Read the two-page paper (PDF) →](papers/sentinel-lattice/main.pdf)** · [Design notes and TeX source](papers/sentinel-lattice/)

## Learn the failure modes

AI security is the boundary between untrusted content, model behavior, tools, memory and the actions an
application can take. The academy walks it from prompt injection and the OWASP lists to agent loops, tool
permissions, RAG, detection engineering and research, with exercises beside the source.

| Boundary | English | Русский |
| --- | --- | --- |
| Instructions hidden in data | [Prompt injection](https://dmitrl-dev.github.io/AISecurity/academy/en/beginner/01-prompt-injection.html) | [Prompt injection](https://dmitrl-dev.github.io/AISecurity/academy/ru/beginner/01-prompt-injection.html) |
| Documents retrieved into context | [RAG security](https://dmitrl-dev.github.io/AISecurity/academy/en/beginner/09-rag-security.html) | [Безопасность RAG](https://dmitrl-dev.github.io/AISecurity/academy/ru/beginner/09-rag-security.html) |
| Model output becoming an action | [Tool-using agents](https://dmitrl-dev.github.io/AISecurity/academy/en/intermediate/agentic/tool-using-agents.html) | [Агенты с инструментами](https://dmitrl-dev.github.io/AISecurity/academy/ru/intermediate/agentic/tool-using-agents.html) |
| Skills installed from a catalogue | [Malicious skills](https://dmitrl-dev.github.io/AISecurity/academy/en/intermediate/agentic/malicious-skills.html) | [Вредоносные скиллы](https://dmitrl-dev.github.io/AISecurity/academy/ru/intermediate/agentic/malicious-skills.html) |
| Context stored for future use | [Agent memory](https://dmitrl-dev.github.io/AISecurity/academy/en/intermediate/agentic/memory.html) | [Память агентов](https://dmitrl-dev.github.io/AISecurity/academy/ru/intermediate/agentic/memory.html) |

[Hands-on labs](https://dmitrl-dev.github.io/AISecurity/academy/en/labs/) · [Agent action evaluation checklist](docs/agent-action-evaluation.md)

## Test a guard on your own data

**Guard Lab** takes labelled JSONL and reports misses, false positives and execution failures separately.
Reports omit input text, text hashes and matched excerpts, and an error never quietly becomes a benign
prediction. No account, API key or GPU; after installation, evaluations stay on your machine.

```bash
guard-lab --demo
```

The demo checks the plumbing on four synthetic inputs; it is not a benchmark. Replace it with your own
labelled prompts and read coverage and errors alongside the confusion counts. Guard Lab uses eight public
pattern engines, not current Spectorn engines. [Install and run →](tools/guard-lab/README.md)

## Protect a live application

**[Spectorn](https://spectorn.ai/)** is the maintained protection layer from the same team. It sits around
prompts, model responses and agent actions, decides on every request, and records each verdict in a
content-free audit. Choose your region on the site to see the current protection scope and access options.

This repository is not a download of the commercial platform, its private corpora or its current detectors.
It is where we teach the problem and publish the tools to check anyone's claims about it, ours included.

**[Open Spectorn →](https://spectorn.ai/)**

## What is in this repository

| Part | Status |
| --- | --- |
| [Academy](https://dmitrl-dev.github.io/AISecurity/academy/en/), English and Russian | Maintained |
| [skill-check](tools/skill-check/README.md) and its plugin for Claude Code and Codex | New, maintained, tested in CI |
| [Hook Lab](tools/hook-lab/README.md) | New, maintained, tested in CI |
| [gomcp-memory](gomcp/cmd/gomcp-memory/README.md), memory for coding agents | New, maintained, tested in CI |
| [eval-bounds](tools/eval-bounds/README.md) and its [browser page](https://dmitrl-dev.github.io/AISecurity/eval-bounds.html) | Maintained, tested in CI |
| [Guard Lab](tools/guard-lab/README.md) | Maintained |
| [Public core 2.0.1](sentinel-core/) | Frozen legacy snapshot; 48 authored regression cases, not a detection benchmark |
| Engine catalogue, research notes, older articles | Historical; earlier figures are not current performance claims |

<details>
<summary>Scope, provenance and safe use</summary>

- Guard Lab evaluates inputs through the pinned, already-public `EngineRegistry.analyze_patterns` endpoint. It
  is not a hosted gateway, an output guard or an evaluation of the full legacy engine catalogue.
- The native worker has process and resource limits; it is not a sandbox for untrusted native code. Read the
  [full contract](tools/guard-lab/README.md).
- Older detection percentages, performance comparisons and installation routes in the archive have not been
  revalidated. Treat them as historical reports.
- Use labs and red-team tools only on systems you own or are explicitly authorized to test. Do not post real
  secrets, customer prompts or private corpora in issues.
- Earlier Syntrex-era material and the [GoMCP organization](https://github.com/syntrex-lab/gomcp) remain
  discoverable for historical context.

</details>

## Contribute

Useful contributions are concrete: a clearer lesson, a reproducible installation bug, an incorrect number, or
a minimal synthetic test case. Say what you expected, what happened and the smallest safe example that
reproduces it. Start with the [contribution guide](docs/CONTRIBUTING.md) and
[open an issue](https://github.com/DmitrL-dev/AISecurity/issues).

**[Documentation](docs/README.md)** · [Security reports](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [How to cite](CITATION.cff) · [License](LICENSE)

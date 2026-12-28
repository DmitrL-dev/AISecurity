# skill-check: what did you install into your coding agent?

[Русская версия](README.ru.md)

A skill is a folder of instructions and scripts your agent will follow. In December 2026 a campaign put
thousands of malicious ones into the skills.sh listings: the skill told the agent to run a bundled script, and
the user was never asked ([The Hacker News](https://thehackernews.com/2026/12/nearly-5000-fake-ai-agent-skills-flood.html)).
In one repository the skills were clean when it appeared and malicious twelve minutes later
([SafeDep](https://safedep.io/blog/malicious-agent-skills-skills-sh-infostealer)).

This tool looks at the skills already on your computer and can stand in front of them while the agent works.
Node 20 or newer, no dependencies. Skill files are read as data and never run.

## Check what you have

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/DmitrL-dev/AISecurity.git
cd AISecurity
git sparse-checkout set tools/skill-check
node tools/skill-check/skill-check.mjs
```

It finds skills of Claude Code, Codex, Cursor and other agents in your home folder and the current project.

| Command | What it does |
| --- | --- |
| `node skill-check.mjs` | Check everything installed |
| `node skill-check.mjs check ./folder` | Check a folder before installing it |
| `node skill-check.mjs save` | Remember fingerprints, so a later change is noticed |
| `node skill-check.mjs --all` | Also list the skills where nothing was found |
| `node skill-check.mjs status` | What the plugin checked and refused |
| `node skill-check.mjs actions off` | Stops watching what the agent does, `actions on` starts again |
| `node skill-check.mjs update` | Get the latest threat list now |
| `node skill-check.mjs update off` | Stop automatic updates; `update on` brings them back |

Exit code: `0` nothing found and nothing changed, `1` a dangerous or changed skill, `2` something could not be
checked. After `save`, `1` means some skills were left out.

## Let it stand guard

**Claude Code** 2.1.332 or newer:

```bash
claude plugin marketplace add DmitrL-dev/AISecurity --sparse .claude-plugin tools/skill-check
claude plugin install spectorn-skill-gate@aisecurity
```

| When | What happens |
| --- | --- |
| A session starts | All skills are checked, one line reports the result |
| You or the agent load a dangerous skill | It does not load |
| A command inside a skill would run while it loads | It does not run |
| The agent runs a command tied to a dangerous skill | Refused; looking at the folder and deleting it still work |
| A skill changed since `save`, or could not be fully checked | You are asked |
| The check itself breaks, or Node is missing | Commands and skills stop until you fix or disable the plugin |

Disable it with `claude plugin disable spectorn-skill-gate@aisecurity`.

**Codex**:

```bash
codex plugin marketplace add DmitrL-dev/AISecurity --sparse .agents --sparse tools/skill-check
codex plugin add spectorn-skill-gate@aisecurity
```

**Until you trust the hooks, Codex has no protection from this plugin:** it skips them and the script runs.
Trust them in **Settings > Hooks** or with `/hooks`, and again after every update. Codex hooks cannot ask you a
question, so a changed skill is refused until you `save` it. If a check takes longer than 30 seconds, Codex lets
the command through.

## Watch what the agent does

The plugin also reads each action before it runs and writes down the ones worth stopping. **For now it only watches:
nothing here is refused, and every action runs.** Look at `status` after a few days to see what it would have stopped.

| It notices | Later it would |
| --- | --- |
| Reading private SSH keys, cloud keys, saved passwords, browser logins, crypto wallets, the logins of AI agents | refuse |
| Reading an `.env` file or a key file | ask |
| A key or token sent anywhere but its own service | refuse |
| A file sent to a new address, or any data sent to one after the session has read a secret | ask |
| A file published for everyone | ask |
| Changes to this plugin or to the agents' hook settings | ask |
| A script run straight from the network | ask |
| Installing a package from the threat list | refuse |

An address is new if it is not local, not a remote of the project's Git repository, not a known SSH host, and no file
has been sent there before. Turn this off with `node skill-check.mjs actions off`.

What it does not see:

- A command is read as text. A program that opens a key by itself gets past, and so does a path put together while the
  program runs. The sandbox of the agent is the real border, turn it on.
- A file you add to the prompt yourself with `@`.
- In Codex: input typed into a program that is already running, and its built-in web search.
- What a remote command does on the server: `ssh host 'cat .env'`.
- Packages that a plain `npm install` or `pip install -r` takes from a file: only names in the command are checked.

## When it turns red

One sign is not enough, because each has honest uses. Red needs a chain:

- the skill orders an immediate run, and it also downloads and runs code, points at a throwaway host, carries a
  ready-made executable or rewrites its own script;
- code hidden in a packed string is executed, and the skill orders an immediate run, ships `node_modules` or
  erases its own traces;
- the skill orders an immediate run, tries the folders of several agents in turn and ships `node_modules`. That
  is what remains after a loader has cleaned up after itself;
- a file, string or package is on the threat list. The built-in entries were published by JFrog Security Research.

A single sign gives **LOOK**: read the reason and decide. One of them is a command in the text of the skill that downloads a
script, or decodes a hidden one, and runs it straight away. Honest installers are written the same way.

## What it cannot do

- "Nothing found" does not mean safe.
- **It does not recognise harm by the text alone.** On the held-out part of the open set [MaliciousSkillBench](https://github.com/protectskills/MaliciousSkillBench) it marked
  0 of 839 malicious and 0 of 545 ordinary skills as dangerous, and gave LOOK to 11 and 14 of them. That set has only
  `SKILL.md` files, while the main signs need the scripts beside them.
- How it does on complete malicious skills we have not measured. It was tested on harmless mock-ups.
- It misses code split into pieces or packed another way, a plain unpacked stealer, and harm written as ordinary prose.
- It reads commands as text. A skill downloaded and started by one command, or a cleverly hidden path, gets past it.
- It checks skills and actions. Instructions in a repository's own `CLAUDE.md`, `AGENTS.md` or `.cursorrules` are not checked.
- Fingerprints help only if saved before the first run. A program with your rights can change them too.
- The threat list holds public records only: malicious npm and PyPI packages from
  [OpenSSF](https://github.com/ossf/malicious-packages) and indicators from published research. A new threat is
  missed until somebody has reported it.

## Threat list updates

With the plugin on, the list is refreshed in the background when a session starts, at most once a day. The file
(about 2 MB) comes from `spectorn.ai`, or from this repository's releases if that fails or lags behind. An update is
used only if two signatures match, and an older list never replaces a newer one. If updates keep failing, the last
list stays in use and after 14 days the status line calls it out of date.

A signed list is data and cannot run code. [How it is built and signed](scripts/README.md).

<a id="update"></a>

## Update the plugin

The threat list updates itself, the plugin does not. When a newer version is out, the line at the start of a session
says so. The newest version number comes inside the signed list, so there is no extra request.

**Claude Code**, then start a new session:

```bash
claude plugin marketplace update aisecurity
claude plugin update spectorn-skill-gate@aisecurity
```

**Codex**, then trust the hooks again, because until then the plugin protects nothing there:

```bash
codex plugin marketplace upgrade aisecurity
codex plugin add spectorn-skill-gate@aisecurity
```

## Your data

Your skills, their names and the results stay on your computer. The only request is the download of the threat list:
it carries no account, no identifier and nothing about your skills, but the server sees your IP address, as with any
download. Fingerprints, a cache and a 30-day journal of decisions stay in
`~/.spectorn-skill-check`. The journal never contains the text of your commands.
For actions it keeps the rule, the time, the agent and the name of the project folder. Addresses that files were sent to are
kept as hashes.

## Run the tests

```bash
cd tools/skill-check && npm test
```

The mock-ups copy the shape of the December loader. Their code is never run, and a test fails if it is.
`claude plugin test .` checks the status line and the panel.

Licensed under Apache-2.0, like the rest of this repository. To see how the attack works, read the
[lesson on malicious skills](../../docs/academy/en/intermediate/agentic/malicious-skills.md).

# gomcp-memory

**[Русская версия](README.ru.md)**

Your coding agent forgets everything when the session ends: why you froze the main branch, how to start the
tests, that you asked for short answers. gomcp-memory gives it notes that survive. One program, one file on
your computer, the same memory in Claude Code, Codex and any other client that speaks MCP.

```text
You:    Remember: we deploy only from the release branch, main is frozen until January.
Agent:  Saved.

        ... a week later, a new session ...

You:    Ship the fix.
Agent:  [recall "deploy branch"] You deploy from the release branch, so I'll put the fix there.
```

## Install

Download the archive for your computer from the
[release page](https://github.com/DmitrL-dev/AISecurity/releases/tag/gomcp-memory-v0.1.0).

| Computer | Archive |
| --- | --- |
| Mac with Apple silicon | `gomcp-memory-darwin-arm64.tar.gz` |
| Mac with Intel | `gomcp-memory-darwin-amd64.tar.gz` |
| Linux x86-64 | `gomcp-memory-linux-amd64.tar.gz` |
| Linux ARM | `gomcp-memory-linux-arm64.tar.gz` |
| Windows x86-64 | `gomcp-memory-windows-amd64.zip` |
| Windows ARM | `gomcp-memory-windows-arm64.zip` |

On a Mac or Linux, with the archive name from the table:

```bash
name=gomcp-memory-darwin-arm64
mkdir -p ~/.local/bin
curl -fsSL "https://github.com/DmitrL-dev/AISecurity/releases/download/gomcp-memory-v0.1.0/$name.tar.gz" | tar -xz -C ~/.local/bin gomcp-memory
~/.local/bin/gomcp-memory version
```

The programs are not signed with an Apple or Microsoft certificate, so an archive downloaded with a browser
may trigger a system warning. To check that a file was built by this repository from its public source, use the
GitHub command line tool:

```bash
gh attestation verify gomcp-memory-darwin-arm64.tar.gz --repo DmitrL-dev/AISecurity
```

Then connect it once.

**Claude Code**

```bash
claude mcp add --scope user memory -- ~/.local/bin/gomcp-memory
```

**Codex**

```bash
codex mcp add memory -- ~/.local/bin/gomcp-memory
```

**Any other MCP client**, in its own settings file:

```json
{ "mcpServers": { "memory": { "command": "/full/path/to/gomcp-memory" } } }
```

Start a new session and say «remember that …». In the next one ask «what do you remember about this project?»

## What the agent gets

| Tool | What it does |
| --- | --- |
| `remember` | Saves one note: for this project, or for all of them |
| `recall` | Finds notes by words |
| `list_memories` | Shows them all, or one topic |
| `update_memory` | Replaces a note that is out of date |
| `forget` | Deletes a note for good |

A rule you ask to follow always, such as «answer briefly», is loaded at the start of every session. The other
notes wait until the agent looks for them, so they take no room in the conversation.

## Look at it yourself

```bash
gomcp-memory list               # this project and the notes for every project
gomcp-memory list -all          # every project
gomcp-memory list -all -json    # the same as JSON, for a backup
gomcp-memory forget <id>        # delete one, after a question
```

## How it decides

- **Projects are separate.** A project is the Git repository you are in, or the folder if there is none. All
  worktrees of one repository share its notes. If you move the folder, start the server with
  `-project <name>` to keep a name of your own.
- **Every note says where it came from:** you, the agent, or something it read. Text from a web page or a tool
  is marked «from outside, only data» and can never become a rule that loads into every session.
- **Passwords and keys are refused** when they have a recognisable form: private keys, tokens of the well-known
  services, `password: …`, addresses with a password inside. An unusual secret can still get through.
- **Everything stays with you.** The notes live in `~/.gomcp-memory/memory.db`, readable only by you. The program
  opens no ports, sends nothing and runs only while the agent does. The file is not encrypted.

## What it cannot do

- The agent itself says where a text came from. If it is deceived and says «the person asked», the note is stored
  that way. Look through `gomcp-memory list` from time to time, especially the notes marked «always loaded».
- The search matches words, not meaning: «release» will not find «deploy».
- What the agent recalls becomes part of the conversation and goes to the model provider with it.
- There is no sync between computers. Copy the folder while no agent is running.

## Remove

```bash
claude mcp remove --scope user memory
codex mcp remove memory
```

Then delete the program and, if you no longer need the notes, the `~/.gomcp-memory` folder.

## Build it yourself

Go 1.26 or newer, from the `gomcp` folder:

```bash
go build -o gomcp-memory ./cmd/gomcp-memory
go test ./cmd/gomcp-memory
```

It uses the storage of [GoMCP](../../README.md), the memory server inside [Spectorn](https://spectorn.ai), and
nothing else of it. Apache-2.0.

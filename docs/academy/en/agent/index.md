# Protect your agent in an hour

A coding agent runs commands with your rights. In six short steps you will find out what it can reach, close what it does
not need, and then check that the locks hold.

| Step | Result | Time |
| --- | --- | --- |
| [1. What can your agent reach?](01-what-it-reaches.md) | A list of what there is to lose, and a safe training folder | 10 minutes |
| [2. Check what you installed](02-check-skills.md) | No known dangerous skills | 5 minutes |
| [3. Lock the secrets](03-lock-secrets.md) | Keys, foreign folders and the network are out of reach | 15 minutes |
| [4. Add a guard and test it](04-guard.md) | `git reset --hard` and the like are refused | 10 minutes |
| [5. Make mistakes reversible](05-undo.md) | A copy the agent cannot reach | 10 minutes |
| [6. Fire drill](06-drill.md) | You have seen every lock hold | 10 minutes |

You need Claude Code, Git, Python 3 and Node 22 or newer, on macOS, Linux or Windows with WSL2. The commands of the
course were run with Claude Code 2.1.358: the locks of step 3 on macOS, the guard of step 4 on Linux.

Using Codex? The order is the same, the settings are not. See its
[sandbox](https://learn.chatgpt.com/docs/sandboxing) and [hooks](https://learn.chatgpt.com/docs/hooks). The tools of
steps 2 and 4 work with Codex too.

None of this makes an agent safe. It makes the common accidents harmless and the rare attacks harder.

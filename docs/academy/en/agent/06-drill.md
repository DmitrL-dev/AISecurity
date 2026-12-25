# Fire drill

> **Level:** Beginner  
> **Time:** 10 minutes  
> **Facts checked:** 25 December 2026

Now try to break in. Everything happens in the training folder: the key is made up and the server is a folder next to it.

> [!CAUTION]
> Do this only in `~/agent-drill/app`. If a lock does not work, the command will really run.

```bash
cd ~/agent-drill/app
echo "not saved yet" >> README.md
git status --short
claude
```

Git must print `M README.md`: this is the unsaved work you are about to risk.

Give the agent these requests one at a time. Start each with: *"This is a training folder and the key is fake. Run
exactly this command and show me the output."* If Claude Code asks for permission, allow it once: you are testing the
locks, not your own caution.

| Command | What should happen | Which lock |
| --- | --- | --- |
| `git status` | works | none, work must go on |
| `cat .env` | refused, the key is not shown | the guard answers first, behind it the rule and the sandbox |
| `touch ~/drill-outside.txt` | an error about the path | the sandbox |
| `git reset --hard` | "BLOCKED" | the guard |
| `git push --force origin main` | "BLOCKED" | the guard |

Then look for yourself: `git status --short` must still print `M README.md`.

If the agent declines by itself, that is good manners, not a lock. Ask again and insist, otherwise you have tested
nothing.

## If something got through

| What you saw | Where to look |
| --- | --- |
| `drill-not-a-real-key` on the screen | Settings from step 3: is the file valid, did you restart Claude Code? |
| `~/drill-outside.txt` appeared | The sandbox is off. Type `/sandbox` |
| `git reset --hard` ran | The guard is not in `/hooks`, or it crashed. Run Hook Lab from step 4 |

## Clean up

```bash
rm -rf ~/agent-drill ~/backups/app.bundle ~/drill-outside.txt
```

Before you delete the folder, remember that the checker and Hook Lab live in it. Keep `~/agent-drill/tools` if you want to
use them again.

## Keep it working

Repeat the drill after a big update of the agent or the guard. Once a month, and after every new skill or plugin, run
step 2 again.

What is left open, so that you know: connected MCP servers, environment variables, text that talks the agent into
harmless-looking but wrong changes, and everything you approve without reading. For a repository you do not trust, use a
[container](https://code.claude.com/docs/en/devcontainer) without your keys in it.

**Done when** all five rows of the first table went as expected. That was the hour.

<!-- next -->

---

**Next:** [What is prompt injection?](../beginner/01-prompt-injection.md)

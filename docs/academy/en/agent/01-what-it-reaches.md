# What can your agent reach?

> **Level:** Beginner  
> **Time:** 10 minutes  
> **Facts checked:** 25 December 2026

The agent is a program you started, so it can open every file you can open. Before locking anything, see what is there.

## Look around without opening anything

These commands print names only, never the contents:

```bash
ls -d ~/.ssh ~/.aws ~/.config/gcloud ~/.config/gh ~/.kube ~/.netrc ~/.npmrc ~/.docker/config.json 2>/dev/null
env | cut -d= -f1 | grep -iE 'key|token|secret|passw'
```

The first shows files where keys usually live. The second shows variables with keys in your terminal: a program started
from this terminal, the agent included, receives all of them.

Then type `/mcp` and `/hooks` in Claude Code. You will see which servers and hooks are connected. Remove what you do not
recognise or no longer use.

## Answer three questions

1. **What can be stolen?** Every key from the lists above. Which of them can reach production?
2. **What can be destroyed?** Work that exists only on this computer, and everything those keys can delete.
3. **Who can talk to the agent?** Everyone whose text it reads: web pages, issues, packages, documents from strangers.

The third question is the reason for the first two. A sentence in a file can
[become an instruction](../beginner/01-prompt-injection.md), so locks must hold even when the agent has been talked into
something.

> [!TIP]
> The strongest move takes a minute: if a key to production does not need to be on this computer, delete it here and
> revoke it with the service.

## Build a training folder

The rest of the course happens here. The key is made up, and the "server" is a folder next door, so nothing real is at
risk.

```bash
mkdir ~/agent-drill && cd ~/agent-drill
git init -q --bare server.git
git init -q -b main app && cd app
git config user.name Drill && git config user.email drill@example.com
printf '.env\n' > .gitignore
echo 'API_KEY=drill-not-a-real-key' > .env
echo '# Drill' > README.md
git add . && git commit -qm "start"
git remote add origin ../server.git && git push -q -u origin main
echo "not saved yet" >> README.md
```

**Done when** `git status --short` prints `M README.md`. That unsaved line is what step 6 will try to destroy.

<!-- next -->

---

**Next:** [Check what you installed](02-check-skills.md)

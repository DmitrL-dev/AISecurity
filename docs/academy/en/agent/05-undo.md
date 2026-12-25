# Make mistakes reversible

> **Level:** Beginner  
> **Time:** 10 minutes  
> **Facts checked:** 25 December 2026

Locks fail one day. What saves you then is a copy the agent cannot touch.

## What brings back what

| Lost | Git commit | `/rewind` in Claude Code | A copy outside the project |
| --- | --- | --- | --- |
| A file the agent edited with its own tools | yes | yes | yes |
| A file changed or deleted by a command | if committed | [usually no](https://code.claude.com/docs/en/checkpointing) | yes |
| Files Git ignores: `.env`, a local database | no | no | yes, if you copied them |
| The whole project folder | if pushed | no | yes |
| History on the server after a force push | from another copy | no | yes |

## Three habits

**1. Commit before you hand over the work.** It takes seconds, and a commit survives almost everything the agent can do by
accident. In your real project:

```bash
git add -A && git commit -m "before the agent"
```

**2. Keep a copy where the sandbox does not let the agent write.** This puts the full history into a single file:

```bash
mkdir -p ~/backups
cd ~/agent-drill/app && git bundle create ~/backups/app.bundle --all
```

And this is how you get it back. A copy you have never restored is only a hope, so try it now:

```bash
git clone ~/backups/app.bundle ~/agent-drill/restored
```

The bundle holds commits only. Uncommitted changes, `.env` and local databases need their own copy.

**3. Forbid the irreversible on the server.** A rule on the server works even if every lock on your computer fails.

- On GitHub, block force pushes to the main branch with a
  [ruleset](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets).
- Give the agent a [token limited to one repository](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens),
  with an expiry date, instead of your own sign-in.
- For databases and clouds, create a separate account that can read but not delete.

**Done when** `~/agent-drill/restored` contains `README.md`, and your real main branch refuses a force push.

<!-- next -->

---

**Next:** [Fire drill](06-drill.md)

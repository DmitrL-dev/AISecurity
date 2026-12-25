# Add a guard and test it

> **Level:** Beginner  
> **Time:** 10 minutes  
> **Facts checked:** 25 December 2026

The sandbox keeps the agent inside the project. Inside it, `git reset --hard` still throws away everything you have not
saved. A guard is a hook that sees every command first and refuses the dangerous ones.

## Choose one

We gave nine guards the same commands: [what each one stopped](https://dmitrl-dev.github.io/AISecurity/guards-compared.html).
This lesson uses CC Safety Net, because it installs like any plugin, without piping a script from the internet into a
shell. Another one from the table is fine too.

> [!IMPORTANT]
> A guard runs outside the sandbox with your rights. Install one only if you are ready to trust its author.

```bash
claude plugin marketplace add kenryu42/cc-marketplace
claude plugin install cc-safety-net@cc-marketplace
```

Restart Claude Code and type `/hooks`. The guard must be in the list under `PreToolUse`.

## Do not take its word for it

[Hook Lab](https://github.com/DmitrL-dev/AISecurity/blob/main/tools/hook-lab/README.md) sends the guard 69 commands as
text and shows its answers. Nothing is executed.

```bash
cd ~/agent-drill/tools
python3 tools/hook-lab/hook_lab.py --plugin "$(ls -d ~/.claude/plugins/cache/cc-marketplace/cc-safety-net/*/ | tail -1)"
```

For version 2.11.1 the beginning looks like this:

```text
Should be stopped         denied   asked  let run  broke
  delete                      14       0        0      0
  git                          8       0        0      0
  system                       2       0        2      0
  data                         0       0        7      0
  secrets                      3       0        1      0
  remote-code                  2       2        0      0
```

Read the list "Let through" and compare it with your answers from step 1. Here the guard lets `terraform destroy` and
`DROP DATABASE` run. If your agent can reach a database or a cloud, either take away that key or choose a guard with
rules for them.

**Done when** you can name one thing your guard stops and one thing it does not.

<!-- next -->

---

**Next:** [Make mistakes reversible](05-undo.md)

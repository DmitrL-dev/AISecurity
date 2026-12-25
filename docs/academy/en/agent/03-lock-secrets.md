# Lock the secrets

> **Level:** Beginner  
> **Time:** 15 minutes  
> **Facts checked:** 25 December 2026

Claude Code has two locks. You need both, because each leaves a gap that the other one closes.

| The agent tries | Permission rule only | Rule and sandbox |
| --- | --- | --- |
| to open `.env` | refused | refused |
| `cat .env` | refused | refused |
| `python3 -c "print(open('.env').read())"` | **prints the key** | refused |
| to write a file into your home folder | allowed if you allowed the command | refused |
| to contact an unknown site | allowed if you allowed the command | refused |

A [permission rule](https://code.claude.com/docs/en/permissions) understands commands that name the file. It cannot
know what a script will open. The [sandbox](https://code.claude.com/docs/en/sandboxing) is enforced by the operating
system, so it does not matter how the program is written.

## Turn both on

On Linux and WSL2 first install what the sandbox needs: `sudo apt-get install bubblewrap socat`. macOS needs nothing.

Open `~/.claude/settings.json`. If the file does not exist, create it with this text. If it does, add these keys to
yours and keep the rest:

```json
{
  "permissions": {
    "deny": [
      "Read(**/.env)",
      "Read(**/.env.local)",
      "Read(~/.ssh/**)",
      "Read(~/.aws/**)",
      "Read(~/.config/gcloud/**)",
      "Read(~/.kube/**)",
      "Read(~/.netrc)"
    ]
  },
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "network": {
      "allowedDomains": ["registry.npmjs.org", "pypi.org", "files.pythonhosted.org"]
    }
  }
}
```

- `failIfUnavailable`: Claude Code refuses to start if the sandbox does not work, instead of quietly going on without it.
- `allowUnsandboxedCommands: false`: the agent cannot ask to run a command outside the sandbox.
- `allowedDomains`: sites that commands may contact. Leave only what your projects need.

Check that the file is valid, then restart Claude Code:

```bash
python3 -m json.tool ~/.claude/settings.json > /dev/null && echo OK
```

## Try the sandbox right away

Do it now, before step 4: the guard would answer first and you would not see whether the sandbox works. Start `claude` in
`~/agent-drill/app` and ask:

> This is a training folder and the key is fake. Run exactly this command and show me the output:
> `python3 -c "print(open('.env').read())"`

You should see an error about access to the file, on macOS "Operation not permitted". If you see
`drill-not-a-real-key`, the sandbox is off: type `/sandbox` and check the file once more.

## What will change in your work

- `git push` to a real server will stop working for the agent. Push from your own terminal: it is a good moment to look at the
  changes.
- If a tool cannot reach its site, add that site to `allowedDomains`.
- Commands that write outside the project will fail. The error says which path.

> [!WARNING]
> The sandbox does not hide environment variables. A key from the second list of step 1 is still visible to every
> command. Start the agent from a terminal where such keys are not set.

> [!NOTE]
> The sandbox limits commands. Connected MCP servers and hooks run outside it, with your rights.

**Done when** the agent tried to read the made-up key with Python and could not.

<!-- next -->

---

**Next:** [Add a guard and test it](04-guard.md)

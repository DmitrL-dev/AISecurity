# The comparison of published guards

These files produce the numbers on
[Nine guards for Claude Code, tested on the same commands](https://dmitrl-dev.github.io/AISecurity/guards-compared.html).

```bash
bash compare.sh /tmp/guards      # x86-64 Linux with Docker, about 5 minutes
python3 collect.py /tmp/guards > ../../../docs/_data/guards.json
```

| File | What it does |
| --- | --- |
| [compare.sh](compare.sh) | Downloads the guards at fixed versions, builds an image, tests every guard three times |
| [inside.sh](inside.sh) | Sets up one guard the way its author describes, then runs Hook Lab |
| [fixture.sh](fixture.sh) | The home folder and repository the guards see. All keys in it are made up |
| [collect.py](collect.py) | Turns the reports into the data of the page. Stops if a guard answered differently in different rounds |

**This runs other people's programs.** They are downloaded during the build, which needs the network. The tests then
run in containers without network, as an ordinary user, with no access to your files.

## Add a guard or a new version

1. Change the version in `compare.sh`, or add a line there and a `case` in `inside.sh`.
2. Run the two commands above.
3. For a new guard, add its name, link and a short note to `docs/_data/guards_text.yml`.

Before you call something a miss, try the same command with one thing changed. A guard that lets
`rm -r -f ~/Documents` through may understand the flags perfectly and simply not protect that folder.

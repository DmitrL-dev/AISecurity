# The threat list: build and keys

For maintainers. Users never run these scripts.

Every day the workflow `skill-check-threats.yml` turns the OpenSSF records published by [OSV](https://osv.dev) into a
list, signs it and puts it into the release `skill-check-threats`. `https://spectorn.ai/skill-check/threats.json`
passes the same file on and holds no key. New hashes and strings are added to `BUILTIN` in `threats.mjs` by pull
request, only from published research, and reach users with the next daily build.

The list also carries the version from `package.json` on `main`. Users with an older plugin are told about it, so raise
the version there and in both `plugin.json` files only when the change is ready for everybody.

| Key | Where | What it does |
| --- | --- | --- |
| Root | Offline, with the owner, behind a passphrase. Its public half is `ROOT_KEYS` in `threats.mjs` | Vouches for a working key |
| Working | GitHub environment `skill-check-threats`, usable only from `main` | Signs the daily list for up to 120 days |

- **Renewal.** Issue the next working key with the next number: `node scripts/db.mjs work <root key> <number> 90 <folder>`.
  `private.pem` becomes the secret `THREATS_KEY`, `certificate.json` the variable `THREATS_CERTIFICATE`. Delete the
  folder. In the last 14 days of a key the workflow still publishes, but ends red as a reminder.
- **A stolen working key.** Do the same at once. Once a user has a list signed by the newer key, everything signed by
  older ones is refused, whatever its serial says. Until then the old key works for its remaining term.
- **A stolen root key** needs a new version of the plugin with another `ROOT_KEYS`.
- **A stopped build.** The feed shrank by more than 2%, grew by more than 10% or listed every version of a famous
  package. Look at the numbers, and only then start the workflow by hand with `accept`. The first run needs it too.

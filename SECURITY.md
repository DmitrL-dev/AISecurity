# Security Policy

## Reporting a Vulnerability

**DO NOT** open a public GitHub issue for security vulnerabilities.

### Private Disclosure

If the repository's **Security** tab offers **Report a vulnerability**, use GitHub
private vulnerability reporting. Otherwise use the contacts below. Never include live
credentials or other people's data in a report; describe where they are instead.

**Email:** chg@live.ru

**Telegram:** [@DmLabincev](https://t.me/DmLabincev)

**Include:**
- Description of the vulnerability
- Steps to reproduce
- Affected component and version (skill-check, gomcp-memory, Hook Lab, Guard Lab, etc.)
- Potential impact
- Your suggested fix (optional)

### Response targets

Best-effort targets for a small team, not a service-level guarantee.

| Stage | Target |
|-------|-----------|
| Acknowledgment | 48 hours |
| Initial assessment | 1 week |
| Fix development | 7-30 days |
| Public disclosure | After fix is released |

### Process

1. **Acknowledgment** — We confirm receipt
2. **Assessment** — We evaluate severity and impact
3. **Communication** — We keep you updated
4. **Fix** — We develop and test a patch
5. **Release** — We publish the fix
6. **Credit** — We credit you (if desired) in commit history

---

## Scope

**Maintained.** Reports about these come first:

| Component | What matters most |
|-----------|-------------------|
| [skill-check](./tools/skill-check) and its plugin | A dangerous skill that starts anyway, a crash that lets commands through, code that runs from a checked folder |
| Its [signed threat list](./tools/skill-check/scripts/README.md) | A list accepted without both valid signatures, an older list that replaces a newer one |
| [gomcp-memory](./gomcp/cmd/gomcp-memory) | Text from outside that becomes a rule for every session, a stored password or key |
| [Hook Lab](./tools/hook-lab) | A command from its cases that is executed |
| [Guard Lab](./tools/guard-lab), [eval-bounds](./tools/eval-bounds) | Input text that leaks into a report, a wrong number |

A dangerous skill that skill-check does not recognise is a gap, not a vulnerability, and may already be public. Tell us
about it privately anyway, with a link and without a copy of the files.

**Historical.** `sentinel-core`, `src`, `shield`, `immune`, `strike`, `micro-swarm` and `sentinel-sdk` are kept for
study. We read reports about them, but a fix is not promised. Do not expose them to the internet or run them in
production.

[Spectorn](https://spectorn.ai/) is a separate product. Send reports about it to security@spectorn.ai.

## Known Considerations

- `signatures/jailbreaks.json` is about 51 MB. If you fork, consider Git LFS.
- `strike/` contains real attack payloads. Use them only on systems you own or are authorized to test.

---

## Contact

- **Security issues:** chg@live.ru
- **General:** [GitHub Issues](https://github.com/DmitrL-dev/AISecurity/issues)
- **Telegram:** [@DmLabincev](https://t.me/DmLabincev)

---

*Last updated: December 2026*

# Check what you installed

> **Level:** Beginner  
> **Time:** 5 minutes  
> **Facts checked:** 28 December 2026

A skill is a folder of instructions your agent follows, often with scripts. In December 2026 thousands of malicious ones
were [published in a popular catalogue](../intermediate/agentic/malicious-skills.md).

## Check the ones you have

```bash
cd ~/agent-drill
git clone -q --depth 1 --filter=blob:none --sparse https://github.com/DmitrL-dev/AISecurity.git tools
cd tools && git sparse-checkout set tools/skill-check tools/hook-lab
node tools/skill-check/skill-check.mjs update
node tools/skill-check/skill-check.mjs
```

The first command downloads the latest signed threat list. The second one reads files and runs nothing from them.
Nothing about your skills leaves the computer.

- **DANGEROUS:** do not start the agent. Open the folder it names and read what the skill asks for. If it was already
  used, treat the keys from step 1 as stolen and replace them.
- **LOOK:** read the reason. Often it is an honest skill with an unusual habit.
- **Nothing found** does not mean safe. It means that no known sign was seen.

## Remember today's state

```bash
node tools/skill-check/skill-check.mjs save
```

Now a skill that changes after an update will be reported the next time you run the check.

> [!NOTE]
> The same check can run at every start of a session, as a plugin:
> [how to install it](https://github.com/DmitrL-dev/AISecurity/blob/main/tools/skill-check/README.md#let-it-stand-guard).

**Done when** the report shows `DANGEROUS: 0` and you have read every line under LOOK.

<!-- next -->

---

**Next:** [Lock the secrets](03-lock-secrets.md)

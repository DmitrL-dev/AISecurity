---
name: status
description: Shows what the Spectorn skill gate checked and blocked, and how fresh its threat list is.
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/skill-check.mjs" status`

Show the report above to the user as it is, in the same language. Do not add advice or run anything.

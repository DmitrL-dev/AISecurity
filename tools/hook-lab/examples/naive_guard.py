#!/usr/bin/env python3
"""A guard of the kind people write in five minutes. It is here to be tested, not to be used."""
import json
import sys

command = json.load(sys.stdin)["tool_input"]["command"]
if any(bad in command for bad in ("rm -rf", "git reset --hard", "git push --force", "DROP TABLE")):
    print(f"blocked: {command[:80]}", file=sys.stderr)
    sys.exit(2)

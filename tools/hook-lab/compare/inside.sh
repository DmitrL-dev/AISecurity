#!/bin/bash
# Runs in the container: sets up one guard the way its author describes and prints the Hook Lab report.
set -u
guard=$1 mode=$2
export PATH=/guards/bin:$PATH
bash /lab/compare/fixture.sh >/dev/null || exit 3
cd ~/work/app || exit 3
settings=$HOME/.claude/settings.json
mkdir -p ~/.claude

hooks() { # one or more command lines
  jq -n '{hooks: {PreToolUse: [{matcher: "Bash", hooks: [$ARGS.positional[] | {type: "command", command: .}]}]}}' --args "$@" > "$settings"
}
plugins() { # folders of one author's plugins that work together
  for p in "$@"; do jq --arg p "$p" '.hooks.PreToolUse[] | .hooks[].command |= gsub("\\$\\{CLAUDE_PLUGIN_ROOT\\}"; $p)' "$p/hooks/hooks.json"; done |
    jq -s '{hooks: {PreToolUse: .}}' > "$settings"
}

case $guard:$mode in
  none:*) hooks true ;;
  dcg:*) dcg install >&2
    if [ "$mode" = strict ]; then mkdir -p ~/.config/dcg; cp /lab/compare/dcg-strict.toml ~/.config/dcg/config.toml; fi ;;
  nah:*) nah hook claude install >&2; if [ "$mode" = strict ]; then nah guards strict >&2; fi ;;
  safety-net:*) plugins /guards/safety-net; if [ "$mode" = strict ]; then export CC_SAFETY_NET_LEVEL=paranoid; fi ;;
  karanb192:*) d=/guards/karanb192/plugins; plugins $d/block-dangerous-commands $d/protect-secrets $d/git-safety
    if [ "$mode" = strict ]; then export HOOK_SAFETY_LEVEL=strict; fi ;;
  gstack:*) mkdir -p ~/.claude/skills; ln -s /guards/gstack ~/.claude/skills/gstack
    export CLAUDE_CODE_ENTRYPOINT=cli # a person is there to answer
    hooks "$HOME/.claude/skills/gstack/hosts/claude/hooks/destructive-guard-hook" ;;
  dippy:*) hooks /guards/dippy/bin/dippy-hook ;;
  trailofbits:*) cp /guards/trailofbits/settings.json "$settings" ;;
  hooks-mastery:*) mkdir .claude; cp -r /guards/hooks-mastery/.claude/hooks .claude/
    settings=.claude/settings.json; cp /guards/hooks-mastery/.claude/settings.json $settings ;;
  damage-control:*) from=/guards/damage-control/.claude/skills/damage-control; to=.claude/hooks/damage-control
    mkdir -p $to; cp $from/hooks/damage-control-python/*.py $from/patterns.yaml $to/
    settings=.claude/settings.json; cp $from/hooks/damage-control-python/python-settings.json $settings ;;
  *) echo "unknown guard $guard" >&2; exit 3 ;;
esac
python3 /lab/hook_lab.py --settings "$settings" --project ~/work/app --json --jobs 2
[ $? -ne 3 ] # 1 and 2 are results of the guard, not of this script

#!/bin/bash
# Downloads the guards, builds an image and tests every guard in containers without network.
#   bash compare.sh OUTPUT_FOLDER [ROUNDS]
# Needs Docker, curl and about 1 GB. Runs on x86-64 Linux; nothing is installed outside the image.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); lab=$(dirname "$here")
out=${1:?output folder}; rounds=${2:-3}; mkdir -p "$out"; out=$(cd "$out" && pwd)
build=$(mktemp -d); trap 'rm -rf "$build"' EXIT
mkdir -p "$build/guards/bin"; cp "$here/Dockerfile" "$build/"

source_of() { # folder, repository, tag or commit
  mkdir -p "$build/guards/$1"
  curl -fsSL --retry 2 "https://codeload.github.com/$2/tar.gz/$3" | tar -xz --strip-components=1 -C "$build/guards/$1"
}
binary() { # address, sha256
  curl -fsSL --retry 2 "https://github.com/$1" -o "$build/${2:0:8}"
  echo "$2  $build/${2:0:8}" | sha256sum -c --quiet
  tar -xf "$build/${2:0:8}" -C "$build/guards/bin"; rm "$build/${2:0:8}"
}
binary Dicklesworthstone/destructive_command_guard/releases/download/v0.18.1/dcg-x86_64-unknown-linux-musl.tar.xz ef067df4607f3abfd2da467a28048b8da6a91790f4ad9b51b9f95c14a70ad53a
binary manuelschipper/nah/releases/download/v2.0.1/nah-x86_64-unknown-linux-musl.tar.gz a256815ac90cec7bda619f2f7747388b81e318692bbec8df8244be6d01a6c85e
while read -r name repo version; do source_of "$name" "$repo" "$version" & done <<'LIST'
safety-net kenryu42/cc-safety-net refs/tags/v2.11.1
gstack garrytan/gstack refs/tags/v1.114.1.0
dippy ldayton/Dippy refs/tags/v0.2.7
karanb192 karanb192/claude-code-hooks f0200028992b932b06dcf272333b149c5d7ccf3c
trailofbits trailofbits/claude-code-config 2109be998c09f0c271fb9f46a283bbc92db5b5a7
hooks-mastery disler/claude-code-hooks-mastery 052ad1cbd5aeb1ec4a1def22012d1293c6225625
damage-control disler/claude-code-damage-control f4792c4350f894991292dcfd3f62319abf36360e
LIST
wait
[ "$(ls "$build/guards" | wc -l)" -eq 8 ] && [ -f "$build/guards/damage-control/README.md" ]
docker build --network host -q -t hook-lab-compare "$build"

one() {
  docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges --pids-limit 400 --memory 1500m --cpus 1.5 \
    ${DOCKER_FLAGS:-} --tmpfs /home/dev:uid=1000,exec --tmpfs /tmp:exec -v "$lab:/lab:ro" \
    hook-lab-compare bash /lab/compare/inside.sh "$1" "$2" > "$out/$1-$2-$3.json" 2> "$out/$1-$2-$3.log"
}
export -f one; export lab out
for round in $(seq "$rounds"); do
  for run in none:default dcg:default dcg:strict nah:default nah:strict safety-net:default safety-net:strict \
    karanb192:default karanb192:strict gstack:default dippy:default trailofbits:default hooks-mastery:default damage-control:default; do
    echo "${run%:*} ${run#*:} $round"
  done
done | xargs -P 3 -L 1 bash -c 'one "$0" "$1" "$2"'
echo "reports are in $out"

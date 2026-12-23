#!/bin/sh
# Build the release archives of gomcp-memory: build.sh <version> <empty output folder>
# Needs Go, tar and zip. The same source, Go version and arguments give the same programs.
set -eu

version=$1
out=$2
cd "$(dirname "$0")/../.."
mkdir -p "$out"
out=$(cd "$out" && pwd)
commit=${COMMIT:-$(git rev-parse HEAD)}
export CGO_ENABLED=0

for target in linux/amd64 linux/arm64 darwin/amd64 darwin/arm64 windows/amd64 windows/arm64; do
  export GOOS="${target%/*}" GOARCH="${target#*/}"
  name="gomcp-memory-$GOOS-$GOARCH"
  program=gomcp-memory
  [ "$GOOS" != windows ] || program=gomcp-memory.exe
  folder="$out/$name"
  mkdir "$folder"

  go build -trimpath -buildvcs=false -ldflags "-s -w -buildid= -X main.version=$version -X main.commit=$commit" \
    -o "$folder/$program" ./cmd/gomcp-memory

  # The licences of everything that is compiled into the program.
  cp ../LICENSE ../NOTICE "$folder/"
  {
    echo "gomcp-memory contains the Go standard library and the modules below."
    printf '\n==== Go ====\n\n'
    cat "$(go env GOROOT)/LICENSE"
    go list -deps -f '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}} {{.Dir}}{{end}}{{end}}' ./cmd/gomcp-memory |
      sort -u | while read -r module module_version module_dir; do
        printf '\n==== %s %s ====\n\n' "$module" "$module_version"
        found=0
        for file in "$module_dir"/LICENSE* "$module_dir"/LICENCE* "$module_dir"/COPYING* "$module_dir"/NOTICE*; do
          [ -f "$file" ] || continue
          cat "$file"
          found=1
        done
        [ "$found" = 1 ] || { echo "no licence file in $module" >&2; exit 1; }
      done
  } > "$folder/THIRD_PARTY_LICENSES"

  if [ "$GOOS" = windows ]; then
    (cd "$folder" && zip -q "$out/$name.zip" "$program" LICENSE NOTICE THIRD_PARTY_LICENSES)
  else
    tar -czf "$out/$name.tar.gz" -C "$folder" "$program" LICENSE NOTICE THIRD_PARTY_LICENSES
  fi
  rm -r "$folder"
done

cd "$out"
sha256sum gomcp-memory-* > SHA256SUMS
cat SHA256SUMS

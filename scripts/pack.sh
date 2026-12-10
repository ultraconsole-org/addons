#!/usr/bin/env bash
# Builds an addon into dist/<id>-<version>.tar.gz: addon.json plus server.wasm, ui.js and ui.css when the
# addon has them. Usage: scripts/pack.sh events
set -euo pipefail

id="${1:?usage: scripts/pack.sh <addon>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
dir="$root/$id"
[ -f "$dir/addon.json" ] || { echo "no addon.json in $id/" >&2; exit 1; }

version="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$dir/addon.json")"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
cp "$dir/addon.json" "$stage/"

if [ -d "$dir/server" ]; then
  echo "· server.wasm"
  (cd "$root" && GOOS=wasip1 GOARCH=wasm CGO_ENABLED=0 go build -trimpath -buildmode=c-shared -ldflags="-s -w -buildid=" -o "$stage/server.wasm" "./$id/server")
fi

if [ -d "$dir/ui" ]; then
  echo "· ui.js"
  (cd "$dir/ui" && npm ci --no-audit --no-fund && npm run build)
  cp "$dir/ui/dist/ui.js" "$stage/"
  [ -f "$dir/ui/dist/ui.css" ] && cp "$dir/ui/dist/ui.css" "$stage/"
fi

mkdir -p "$root/dist"
out="$root/dist/$id-$version.tar.gz"
files=$(cd "$stage" && ls)
# Fixed owner and times: the same sources give the same package.
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime='2000-01-01 00:00Z' -C "$stage" -cf - $files | gzip -n -9 > "$out"
(cd "$root/dist" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
echo "✓ $out"
cat "$out.sha256"

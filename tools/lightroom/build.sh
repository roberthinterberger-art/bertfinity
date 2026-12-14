#!/bin/bash
# Bertfinity Fotobrücke: baut resources/lightroom aus lightroom-mcp (MIT, Marcin Skalski) neu.
#
# Ablauf: Quelle auf Commit dd61abf (0.27.0) holen, tools/lightroom/lightroom-mcp.patch anwenden,
# Server (TypeScript) einmal mit dem Compiler aus dem Lockfile übersetzen, Laufzeit-Pakete genau
# nach Lockfile holen (npm ci, ohne Installationsskripte), alles nach <ziel> kopieren.
# Die App selbst hat weiter keinen Build-Schritt: resources/lightroom ist eingecheckt.
#
# Aufruf:  tools/lightroom/build.sh [<ziel>]          (Standard: <repo>/resources/lightroom)
#   LRMCP_SRC=<git-ordner>  vorhandenen Klon nehmen statt von GitHub zu laden
#   BF_KEEP=1               Arbeitsordner behalten (Pfad steht am Ende)
# Vergleichen (QA): in einen leeren Ordner bauen und mit `diff -r -x .gitignore` gegen resources/lightroom prüfen.
set -euo pipefail

COMMIT=dd61abf32dc2ab05bd06d928709d66fc0ee7ca61
REPO_URL=https://github.com/Automaat/lightroom-mcp.git
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
ZIEL="${1:-$ROOT/resources/lightroom}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/bf-lightroom.XXXXXX")"
[[ -n "${BF_KEEP:-}" ]] || trap 'rm -rf "$WORK"' EXIT

echo "Arbeitsordner: $WORK"
if [[ -n "${LRMCP_SRC:-}" ]]; then
  git clone -q "$LRMCP_SRC" "$WORK/src"
else
  git clone -q "$REPO_URL" "$WORK/src"
fi
git -C "$WORK/src" -c advice.detachedHead=false checkout -q "$COMMIT"
git -C "$WORK/src" apply --index "$HERE/lightroom-mcp.patch"

# Server übersetzen (Entwicklungs-Pakete nur hier im Arbeitsordner, ohne Installationsskripte).
cd "$WORK/src/server"
npm ci --ignore-scripts --no-audit --no-fund --loglevel=error
./node_modules/.bin/tsc -p tsconfig.json --outDir "$WORK/out/dist" \
  --declaration false --declarationMap false --sourceMap false

# Nur die Laufzeit-Pakete (10 Stück) genau nach Lockfile.
mkdir -p "$WORK/out"
cp package.json package-lock.json "$WORK/out/"
cd "$WORK/out"
npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error
rm -f package-lock.json
# Nur zum Laufen Nötiges: Typ-Beschreibungen und Source-Maps weg (spart rund 10 MB).
find node_modules -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.cts' -o -name '*.d.mts' \) -delete
cp "$HERE/server-package.json" package.json
cp "$WORK/src/LICENSE" LICENSE

# Ergebnis ablegen (ersetzt den alten Stand im Ziel).
mkdir -p "$ZIEL"
rm -rf "$ZIEL/server" "$ZIEL/BertfinityFotobruecke.lrplugin"
cp -R "$WORK/out" "$ZIEL/server"
cp -R "$WORK/src/plugin/BertfinityFotobruecke.lrplugin" "$ZIEL/BertfinityFotobruecke.lrplugin"
echo "Fertig: $ZIEL"
ls "$ZIEL/server/node_modules" "$ZIEL/server/node_modules/@modelcontextprotocol" "$ZIEL/server/node_modules/@opentelemetry"

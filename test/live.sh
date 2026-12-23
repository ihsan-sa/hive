#!/bin/sh
# What a person gets from the live site, checked end to end: sh test/live.sh [SITE]
# - the download page links exactly the five files (no 404 button, no file without a button)
#   Hive-Setup.zip (releases after 0.3.5) may have a button too, and is checked like the rest when the release has it
# - each /downloads/NAME redirects to the release that /app-version.json names (app-vVERSION), not another
# - each file, downloaded through the site as a browser does, matches that release's SHA256SUMS
# Prints `ok live NAME` per file and `ok live site VERSION` at the end; FAILED lines otherwise.
set -u
SITE=${1:-https://hivelab.ca}
FILES="Hive-Setup.exe Hive-linux-amd64.deb Hive-linux-x86_64.rpm Hive-mac-arm64.zip Hive-mac-x64.zip"
W=$(mktemp -d "${TMPDIR:-/tmp}/live.XXXXXX"); trap 'rm -rf "$W"' EXIT
bad=0; fail() { echo "FAILED live $*"; bad=1; }

V=$(curl -fsS "$SITE/app-version.json" | sed -n 's/.*"version" *: *"\([0-9.]*\)".*/\1/p')
[ -n "$V" ] || { echo "FAILED live: no version in $SITE/app-version.json"; exit 1; }
TAG=app-v$V

curl -fsSL "$SITE/download" > "$W/page.html" || { echo "FAILED live: no $SITE/download"; exit 1; }
linked=$(grep -oE 'href="/downloads/[^"]+"' "$W/page.html" | sed 's#href="/downloads/##; s#"$##' | grep -vx Hive-Setup.zip | sort -u | tr '\n' ' ')
want=$(echo $FILES | tr ' ' '\n' | sort | tr '\n' ' ')
[ "$linked" = "$want" ] || fail "page links: '$linked', want '$want'"

loc() { curl -sS -o /dev/null -w '%{redirect_url}' "$SITE/downloads/$1"; }
case "$(loc SHA256SUMS)" in */releases/download/$TAG/SHA256SUMS) ;; *) fail "SHA256SUMS does not point at $TAG: $(loc SHA256SUMS)";; esac
curl -fsSL "$SITE/downloads/SHA256SUMS" > "$W/SHA256SUMS" || { echo "FAILED live: no SHA256SUMS"; exit 1; }
OWN="$(dirname "$0")/own-download"   # each fetch below reaches GitHub: log it so test/downloads.sh does not count it
"$OWN" "$TAG" SHA256SUMS live.sh
if grep -q ' [ *]\{0,1\}Hive-Setup\.zip$' "$W/SHA256SUMS"; then FILES="$FILES Hive-Setup.zip"
elif grep -q 'href="/downloads/Hive-Setup.zip"' "$W/page.html"; then fail "page links Hive-Setup.zip, which $TAG does not have"; fi

for f in $FILES; do
  to=$(loc "$f")
  case "$to" in */releases/download/$TAG/$f) ;; *) fail "$f points at '$to', not release $TAG"; continue;; esac
  "$OWN" "$TAG" "$f" live.sh
  curl -fsSL -A 'Mozilla/5.0' -o "$W/$f" "$SITE/downloads/$f" || { fail "$f: download failed"; continue; }
  want=$(awk -v f="$f" '$2==f || $2=="*"f {print $1}' "$W/SHA256SUMS")
  got=$(sha256sum "$W/$f" | cut -d' ' -f1)
  [ -n "$want" ] || { fail "$f: not in SHA256SUMS"; continue; }
  [ "$got" = "$want" ] && echo "ok live $f $(wc -c < "$W/$f") bytes, sum matches $TAG" || fail "$f: sum $got, SHA256SUMS says $want"
  rm -f "$W/$f"
done
[ $bad = 0 ] && echo "ok live site $V: page, redirects and all files match release $TAG"
exit $bad

#!/bin/bash
# test/aalimit.sh OUT : Ubuntu 24.04's AppArmor limit on bubblewrap, on a real 24.04 machine (a CI runner), after
# `install.sh --this-account` (what the app runs) printed OUT. Does the Hive's own sandbox check fail with the limit on,
# and does each line a person is given (the app's card, then the installer's text) make it pass? Needs sudo; changes
# /etc/apparmor.d/bwrap, so it runs only on a throwaway machine (HIVE_APP_REAL=1).
set -u
[ "${HIVE_APP_REAL:-}" = 1 ] && [ -f "${1:-}" ] || { echo "usage: HIVE_APP_REAL=1 test/aalimit.sh INSTALLER-OUTPUT"; exit 2; }
out=$1; bad=0
fail() { echo "FAILED $*"; bad=1; }
limit=/proc/sys/kernel/apparmor_restrict_unprivileged_userns
echo "apparmor_restrict_unprivileged_userns: $(cat $limit 2>/dev/null || echo none)"
echo "bubblewrap: $(command -v bwrap || echo missing)"
echo "profiles naming bwrap: $(grep -ls '/usr/bin/bwrap' /etc/apparmor.d/* 2>/dev/null | tr '\n' ' ')"
[ "$(cat $limit 2>/dev/null)" = 1 ] || { fail "the limit is off here, so this machine can't answer"; exit 1; }
# Ubuntu's desktop brings bubblewrap; a server image may not.
command -v bwrap >/dev/null || sudo apt-get install -y -qq bubblewrap >/dev/null
# The Hive runs with HOME set to its own folder, and sandbox.py finds its files from there.
check() { (cd "$HOME/hive/core" && HOME="$HOME/hive" python3 -c 'import json,sandbox; print(json.dumps(sandbox.check()))'); }
field() { python3 -c 'import json,sys; print(json.loads(sys.argv[1])[sys.argv[2]])' "$1" "$2"; }
undo() { sudo apparmor_parser -R /etc/apparmor.d/bwrap; sudo rm -f /etc/apparmor.d/bwrap; }

c=$(check); echo "check before: $c"
[ "$(field "$c" works)" = False ] && echo "ok limit on: the sandbox check fails and says why" || fail "the check passes with the limit on"

line=$(field "$c" fix | sed -n 's/.*then run: \(sudo install .*\)$/\1/p')
[ -n "$line" ] || fail "the check gives no line to run"
echo "the app's line: $line"; bash -c "$line" || fail "the app's line ended with an error"
c=$(check); echo "check after the app's line: $c"
[ "$(field "$c" works)" = True ] && echo "ok app's line: the sandbox works" || fail "the app's line doesn't make the sandbox work"

undo; c=$(check); echo "check with that profile taken away: $(field "$c" works)"
[ "$(field "$c" works)" = False ] || fail "taking the profile away left the sandbox working, so the next step proves nothing"
line=$(sed -n "s/^  \(printf '.*sudo tee \/etc\/apparmor.d\/bwrap.*\)$/\1/p" "$out" | head -n 1)
[ -n "$line" ] || fail "the installer printed no line to run"
echo "the installer's line: $line"; bash -c "$line" || fail "the installer's line ended with an error"
c=$(check); echo "check after the installer's line: $c"
[ "$(field "$c" works)" = True ] && echo "ok installer's line: the sandbox works" || fail "the installer's line doesn't make the sandbox work"
[ $bad = 0 ] && echo "ok ubuntu 24.04 sandbox: stopped by the limit, and either line fixes it"
exit $bad

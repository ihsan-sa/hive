#!/bin/sh
# Uninstall the Hive on Linux. One line:
#   curl -fsSL https://hivelab.ca/uninstall.sh | sh
# Deletes the hive user (or HIVE_USER=name) and its home, after you type delete.
# Your projects, notes and board stay unless you say to delete them: they're moved to ~/hive-kept-DATE first, all of them or none: if that fails, nothing is deleted and the Hive starts again. HIVE_KEEP=projects,notes,board (any of them, or none) answers without asking.
# Claude Code stays signed in only inside that home, so its sign-in goes too.
# A Hive inside your own account (sh -s -- --this-account) removes only its folder, services and command. It never deletes your account.
set -eu

die() { echo "hive: $*" >&2; exit 1; }

# The AppArmor profile the install may have added. It's for the whole machine, so this only tells you. The same bytes as get.sh, get-mac.sh and sandbox.py's _userns_fix().
AA_TEXT='# installed by the Hive\nabi <abi/4.0>,\ninclude <tunables/global>\nprofile bwrap /usr/bin/bwrap flags=(attach_disconnected,mediate_deleted) {\n  allow capability,\n  allow file rwlkm /{**,},\n  allow network,\n  allow unix,\n  allow ptrace,\n  allow signal,\n  allow mqueue,\n  allow io_uring,\n  allow userns,\n  allow mount,\n  allow umount,\n  allow pivot_root,\n  allow dbus,\n  allow pix /** -> &bwrap//&unpriv_bwrap,\n}\nprofile unpriv_bwrap flags=(attach_disconnected,mediate_deleted) {\n  allow file rwlkm /{**,},\n  allow network,\n  allow unix,\n  allow ptrace,\n  allow signal,\n  allow mqueue,\n  allow io_uring,\n  allow userns,\n  allow mount,\n  allow umount,\n  allow pivot_root,\n  allow dbus,\n  allow pix /** -> &unpriv_bwrap,\n  audit deny capability,\n}\n'
bwrap_note() {
  f="${HIVE_AA_DIR:-/etc/apparmor.d}/bwrap"
  [ -e "$f" ] || return 0
  if printf "$AA_TEXT" | cmp -s - "$f"; then
    echo "The AppArmor profile the Hive added is still at $f, and nothing here changed it. It re-allows unprivileged user namespaces for bubblewrap, for every user of this machine. Other bubblewrap programs may rely on it. To remove it: sudo apparmor_parser -R $f && sudo rm $f"
  else
    echo "$f isn't the text the Hive wrote, so nothing changed there."
  fi
}

# The Chrome its owner let root install for the factory cart (shopchrome.py). Every Hive on the machine shares it, so this only tells you.
chrome_note() {
  c="${HIVE_CHROME_DIR:-/var/lib/hive-chrome}"; set -- "${HIVE_AA_DIR:-/etc/apparmor.d}"/hive-chrome-*
  [ -e "$1" ] || set --
  [ -e "$c" ] || [ $# -gt 0 ] || return 0
  echo "The Chrome the Hive uses for the factory cart is still on this machine. If no other Hive here uses it, remove it with: $(for f in "$@"; do printf "sudo apparmor_parser -R %s; sudo rm %s; " "$f" "$f"; done)sudo rm -r $c"
}

# The app-menu icon get.sh made, in the account that ran it (yours). Only the one it made.
launcher_gone() {
  D="${XDG_DATA_HOME:-$HOME/.local/share}"
  if grep -qs '^# made by the Hive install' "$D/applications/hive.desktop"; then rm -f "$D/applications/hive.desktop" "$D/icons/hicolor/512x512/apps/hive.png"; grep -qs "^# made by the Hive install" "$D/hive-launch.sh" && rm -f "$D/hive-launch.sh"; fi
}

# What can stay: your projects, notes (the knowledge base) and board (your chats, with their files). Each stays unless you say to delete it.
ask_del() {
  printf "Delete %s too? [y/N] " "$2" >/dev/tty
  read -r a </dev/tty || a=""
  case "$a" in y | Y | yes | Yes | YES) ;; *) KEEP="$KEEP $1" ;; esac
}
choose_keep() {
  KEEP=""
  if [ -n "${HIVE_KEEP+set}" ]; then
    for k in $(echo "$HIVE_KEEP" | tr ',' ' '); do
      case "$k" in projects | notes | board) KEEP="$KEEP $k" ;; none) ;; *) die "HIVE_KEEP takes projects, notes, board or none, not $k" ;; esac
    done
    return 0
  fi
  echo "Your projects, notes and board can stay, moved to a folder of their own. Press Enter to keep each one, or type y to delete it too."
  ask_del projects "your projects (projects)"
  ask_del notes "the Hive's notes (kb)"
  ask_del board "the board: your chats and their files (board.jsonl, files)"
}
# HIVE_CONFIRM=<the Hive's user> answers "Type delete" without a terminal (the Hive app asks the person to type the name); any other name changes nothing.
confirm() {
  if [ -n "${HIVE_CONFIRM+set}" ]; then [ "$HIVE_CONFIRM" = "$1" ] || die "HIVE_CONFIRM names ${HIVE_CONFIRM:-nobody}, not $1, so nothing changed"; return 0; fi
  printf "Type delete to go ahead: " >/dev/tty
  read -r answer </dev/tty
  [ "$answer" = delete ] || die "nothing changed"
}
asks_nothing() { [ -n "${HIVE_CONFIRM+set}" ] && [ -n "${HIVE_KEEP+set}" ]; }
keep_paths() { for k in $KEEP; do case "$k" in projects) echo projects ;; notes) echo kb ;; board) echo board.jsonl; echo files ;; esac; done; }
keep_words() { w=$(echo $KEEP | sed 's/ /, /g; s/\(.*\), /\1 and /'); echo "${w:-nothing}"; }
kept_dir() { b="$1/hive-kept-$(date +%Y%m%d)"; k="$b"; n=2; while [ -e "$k" ]; do k="$b-$n"; n=$((n + 1)); done; echo "$k"; }

# Put what stays in $K, all of it or none, then hand it to $1 (empty: leave it as it is). What sits on another disk than $K is copied first, and
# nothing leaves the Hive until every copy is done, so a full disk stops it here. The rest is renamed, which takes no room. WHY is what went wrong.
disk() { $ROOT stat -c '%d %m' "$1" 2>/dev/null || true; }
keep() {
  MOVED=""; LEFT=""; HANDED=""; to=$(disk "$K")
  for step in copy move; do
    for p in $(keep_paths); do
      $ROOT test -e "$H/$p" || continue
      if [ "$(disk "$H/$p")" = "$to" ]; then how=move; else how=copy; fi
      [ "$how" = "$step" ] || continue
      if [ "$how" = copy ]; then
        WHY=$($ROOT cp -a "$H/$p" "$K/" 2>&1) || return 1
      else
        WHY=$($ROOT mv "$H/$p" "$K/" 2>&1) || { ! $ROOT test -e "$K/$p" || LEFT=1; return 1; }
        MOVED="$MOVED $p"
      fi
    done
  done
  [ -z "$1" ] || { HANDED=1; WHY=$($ROOT chown -R "$1" "$K" 2>&1); }
}
# After a keep that failed: what had moved goes back into the Hive (as $1's, if it was being handed over), and $K goes. $K stays if anything in it may be the only copy.
put_back() {
  for p in $MOVED; do
    $ROOT mv -T "$K/$p" "$H/$p" || return 1
    [ -z "$HANDED" ] || $ROOT chown -R "$1" "$H/$p" || return 1
  done
  [ -z "$LEFT" ] || return 1
  $ROOT rm -rf "${K:?}"
}
# keep_failed RUNNING BACK: the last line, which the Hive app shows. RUNNING: how the Hive is now; BACK: put_back worked (yes or no).
keep_failed() {
  why=$(printf '%s\n' "$WHY" | head -n 1)
  if [ "$2" = yes ]; then what="Nothing was deleted, and the Hive still has everything"; else what="Nothing was deleted, but your files may be in either place, so look in both: $H and $K"; fi
  die "couldn't put $(keep_words) in $K (${why:-no reason given}). $what. $1"
}

# What install.sh made as root for every Hive on this machine: hive-pin with its socket, hive-admin and the list of ports. They go with the last Hive. Only files the Hive wrote.
# Another Hive: a user with a finished one, or a user still here that install.sh gave a port or a pin folder (an install under way).
other_hives() {
  $ROOT sh -c 'getent passwd >/dev/null || exit 1; { getent passwd | while IFS=: read -r u _ _ _ _ h _; do [ ! -e "$h/.hive-installed" ] || echo "$u"; done
    { cut -d" " -f1 "$1" 2>/dev/null; ls "$2" 2>/dev/null; } | while read -r u; do [ -z "$(getent passwd "$u")" ] || echo "$u"; done; } | sort -u' sh "$PL" "$WD"
}
shared_gone() {
  o=$(other_hives) || { echo "Couldn't check for other Hives here, so hive-pin and hive-admin stay."; return 0; }
  [ -z "$o" ] || return 0
  S="${HIVE_SBIN:-/usr/local/sbin}"; N="${HIVE_UNITS:-/etc/systemd/system}"; mine=""; left=""; on=""
  if grep -qs "^Description=The Hive's one-time pin link" "$N/hive-pin.socket"; then $ROOT systemctl disable --now hive-pin.socket >/dev/null 2>&1 || on=1; mine="$N/hive-pin.socket $N/sockets.target.wants/hive-pin.socket"; fi
  ! grep -qs "^Description=The Hive's one-time pin link" "$N/hive-pin@.service" || mine="$mine $N/hive-pin@.service"
  ! grep -qs '^"""hive-pin: ' "$S/hive-pin" || mine="$mine $S/hive-pin"
  ! grep -qs '^"""hive-admin list ' "$S/hive-admin" || mine="$mine $S/hive-admin"
  for f in $mine "$PL" "$PL.lock"; do $ROOT rm -f "$f" 2>/dev/null || left="$left $f"; done
  case "$mine" in *"$N/"*) $ROOT systemctl daemon-reload 2>/dev/null || true ;; esac
  # Only when empty: install.sh's notes on other accounts are in the first one, a pin folder kept with a board is in the last.
  $ROOT rmdir "${HIVE_MADE:-/var/lib/hive/made}" "$(dirname "$PL")" "$WD" 2>/dev/null || true
  if [ -n "$left" ]; then echo "This was the last Hive here, but these couldn't be deleted. To delete them: sudo rm$left"
  elif [ -n "$mine" ]; then echo "This was the last Hive here, so the files all Hives shared are gone too: hive-pin, its socket and hive-admin."; fi
  [ -z "$on" ] || echo "Couldn't stop hive-pin's socket, so it may listen on 127.0.0.1:857 until you restart this machine. To stop it now: sudo systemctl stop hive-pin.socket"
}

this_account() {
  ROOT=""
  [ "$(id -u)" != 0 ] || die "--this-account is for your own account, and this is root"
  H="${HIVE_DIR:-$HOME/hive}"; H="${H%/}"
  [ "$H" != "${HOME%/}" ] || die "that's your home folder, so I won't touch it"
  [ -e "$H/.hive-account" ] && [ "$(cat "$H/.hive-account")" = "$HOME" ] || die "$H isn't a Hive installed in this account, so I won't touch it. If yours is in another folder, put HIVE_DIR=/its/path just before sh"

  ( : </dev/tty ) 2>/dev/null || die "this needs a terminal to ask you"
  choose_keep
  K=""; [ -z "$KEEP" ] || K=$(kept_dir "$(dirname "$H")")
  echo "This deletes $H and its Claude sign-in, and ends its agents. Kept: $(keep_words)${K:+, moved to $K}. The rest of your account stays."
  printf "Type delete to go ahead: " >/dev/tty
  read -r answer </dev/tty
  [ "$answer" = delete ] || die "nothing changed"

  # A new Hive here signs in to a board factory only if no agent ever ran outside the sandbox in this account (install.sh reads both).
  BOXED=""; [ ! -f "$H/.hive/boxed-since-install" ] || BOXED=1
  [ -n "$BOXED" ] || echo "A Hive in this account may have run agents outside the sandbox, so a new Hive here can't sign in to a board factory." > "$HOME/.hive-ran-unboxed" || die "couldn't write $HOME/.hive-ran-unboxed, so nothing changed"
  [ -z "$K" ] || mkdir "$K" || die "couldn't make $K, so nothing changed"
  [ -z "$K" ] || [ -z "$BOXED" ] || : > "$K/.always-boxed" || true

  WAS=""; for n in hive-report.timer hive-update.timer hive-asks.timer hive-outcomes.timer hive-progress.timer hive-remind.timer hive-dash.service hive-starter.service; do ! systemctl --user is-active -q "$n" 2>/dev/null || WAS="$WAS $n"; done
  systemctl --user stop hive-report.timer hive-report.service hive-update.timer hive-update.service hive-asks.timer hive-asks.service hive-outcomes.timer hive-outcomes.service hive-progress.timer hive-progress.service hive-remind.timer hive-remind.service hive-dash.service hive-starter.service 2>/dev/null || true
  # The starter leaves its agents running when it stops, so end them too. Only this service's agents: your own sessions aren't in it.
  systemctl --user kill -s KILL hive-starter.service hive-update.service 2>/dev/null || true
  systemctl --user reset-failed hive-starter.service hive-dash.service hive-update.service 2>/dev/null || true
  # Agents' sandboxes and the broker they talk through. The broker and a sandbox started by the web terminal's door aren't in a service, so end them by name. Only this folder's.
  pkill -KILL -f "^[^ ]*python[^ ]* -I $H/core/broker\.py( |\$)" 2>/dev/null || true
  pkill -KILL -f "^[^ ]*bwrap .*--bind $H/\.sandbox/home " 2>/dev/null || true
  if [ -n "$K" ] && ! keep ""; then
    back=yes; put_back "" || back=no
    if [ -z "$WAS" ]; then now="It is stopped, as it was"; elif systemctl --user start $WAS 2>/dev/null; then now="It is running again"; else now="It is stopped; to start it: systemctl --user start$WAS"; fi
    keep_failed "$now" "$back"
  fi
  systemctl --user disable hive-report.timer hive-update.timer hive-asks.timer hive-outcomes.timer hive-progress.timer hive-remind.timer hive-dash.service hive-starter.service 2>/dev/null || true
  U="$HOME/.config/systemd/user"
  for n in hive-report.service hive-starter.service hive-dash.service hive-update.service hive-asks.service hive-outcomes.service hive-progress.service hive-remind.service; do rm -rf "${U:?}/$n" "${U:?}/$n.d"; done
  rm -f "$U/hive-update.timer" "$U/hive-report.timer" "$U/hive-asks.timer" "$U/hive-outcomes.timer" "$U/hive-progress.timer" "$U/hive-remind.timer" "$U/hive-timers-on"
  systemctl --user daemon-reload 2>/dev/null || true
  W="$HOME/.local/bin/hive"
  if grep -qs '^# made by the Hive install' "$W"; then rm -f "$W"; fi
  rm -rf "${H:?}"
  launcher_gone
  echo "Removed."
  [ -z "$K" ] || echo "Kept in $K: $(keep_words)."
  bwrap_note
  chrome_note
}

main() {
  if [ "$(uname -s)" = Darwin ]; then die "on a Mac, the test build has its own line: curl -fsSL https://hivelab.ca/uninstall-mac.sh | sh"; fi
  for a in "$@"; do case "$a" in --this-account) this_account; return 0 ;; *) die "unknown option $a" ;; esac; done
  U="${HIVE_USER:-hive}"
  case "$U" in "" | -* | root | *[!a-z0-9_-]*) die "HIVE_USER must be a plain user name other than root, not $U" ;; esac
  if [ "$(id -u)" = 0 ]; then ROOT=""; else command -v sudo >/dev/null 2>&1 || die "this needs root"; ROOT="sudo"; fi
  # Run as root by pkexec (the Hive app): what stays goes to the home of the person who asked, and is theirs.
  ME_HOME="$HOME"; ME_ID="$(id -u):$(id -g)"
  if [ -z "$ROOT" ] && [ -n "${PKEXEC_UID:-}" ]; then
    case "$PKEXEC_UID" in *[!0-9]*) die "PKEXEC_UID isn't a number, so nothing changed" ;; esac
    ME_HOME=$(getent passwd "$PKEXEC_UID" | cut -d: -f6); ME_ID="$PKEXEC_UID:$(getent passwd "$PKEXEC_UID" | cut -d: -f4)"
    [ -d "$ME_HOME" ] || die "can't find the home of user $PKEXEC_UID, so nothing changed"
  fi
  if ! id "$U" >/dev/null 2>&1; then
    [ ! -e "$HOME/hive/.hive-account" ] || die "no user $U, but there's a Hive in $HOME/hive. To remove that, add: sh -s -- --this-account"
    die "no user $U, so nothing to remove"
  fi
  H=$(getent passwd "$U" | cut -d: -f6)
  $ROOT test -e "$H/.hive-installed" || die "$U doesn't have a Hive installed by this package, so I won't touch it"

  case "${ME_HOME%/}/" in "${H%/}"/*) die "run this from your own account, not from $U's" ;; esac
  asks_nothing || [ -r /dev/tty ] || die "this needs a terminal to ask you"
  choose_keep
  K=""; [ -z "$KEEP" ] || K=$(kept_dir "$ME_HOME")
  echo "This deletes the user $U and $H, with its Claude sign-in. Kept: $(keep_words)${K:+, moved to $K}."
  confirm "$U"
  [ -z "$K" ] || mkdir "$K" || die "couldn't make $K, so nothing changed"

  LINGER=$($ROOT loginctl show-user "$U" -p Linger --value 2>/dev/null || true)   # yes: it runs, also after a restart. The app's Stop turns this off.
  $ROOT loginctl disable-linger "$U" 2>/dev/null || true
  $ROOT loginctl terminate-user "$U" 2>/dev/null || true
  $ROOT pkill -KILL -u "$U" 2>/dev/null || true
  sleep 1
  if [ -n "$K" ] && ! keep "$ME_ID"; then
    back=yes; put_back "$(id -u "$U"):$(id -g "$U")" || back=no
    M="user@$(id -u "$U").service"
    if [ "$LINGER" != yes ]; then now="It is stopped, as it was"
    elif $ROOT systemctl reset-failed "$M" 2>/dev/null || true; $ROOT loginctl enable-linger "$U" 2>/dev/null && $ROOT systemctl start "$M" 2>/dev/null; then now="It is running again"
    else now="It is stopped; to start it: sudo loginctl enable-linger $U && sudo systemctl start $M"; fi
    keep_failed "$now" "$back"
  fi
  $ROOT userdel -r "$U" 2>/dev/null || { [ -z "$K" ] || echo "Kept in $K: $(keep_words)."; false; } || die "couldn't delete $U; check for its processes and run: sudo userdel -r $U"
  PL="${HIVE_PORTS:-/var/lib/hive/ports}"   # give its port back, under the lock install.sh takes
  ! $ROOT test -f "$PL" || $ROOT flock "$PL.lock" sed -i "/^$U /d" "$PL" 2>/dev/null || true
  $ROOT rm -f "${HIVE_MADE:-/var/lib/hive/made}/${U:?}" "${HIVE_MADE:-/var/lib/hive/made}/${U:?}.new" "${HIVE_MADE:-/var/lib/hive/made}/${U:?}.lock" 2>/dev/null || true
  # The Hive's id and the devices it trusted, which install.sh pinned as root. A kept board needs them: in a new Hive of this name without them, its posts would show as signed for another Hive.
  WD="${HIVE_WORD_DIR:-/var/lib/hive-word}"; W="$WD/${U:?}"
  if ! $ROOT test -e "$W"; then :
  elif case " $KEEP " in *" board "*) true ;; *) false ;; esac; then echo "Also kept: $W, the devices this Hive trusted, so your kept board still shows who wrote what in a new Hive named $U. Without the board you don't need it: sudo rm -r $W"
  else $ROOT rm -rf "$W" || echo "Couldn't delete $W, the devices this Hive trusted. To delete it: sudo rm -r $W"; fi
  shared_gone
  launcher_gone
  echo "Removed."
  [ -z "$K" ] || echo "Kept in $K: $(keep_words)."
  bwrap_note
  chrome_note
}

main "$@"

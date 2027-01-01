#!/bin/sh
# test/oldhive.sh : makes a stand-in of the old Hive (v0.x) in this account, as the old Go program left it: its command, its user
# service, and ~/hive with a project (with git history and goals), a note, a chat and a sign-in that must not come across.
# The same marks as core dist/test_get.sh's stand-in. For throwaway machines only: it refuses where ~/hive exists.
set -eu; : "${XDG_RUNTIME_DIR:=/run/user/$(id -u)}"; export XDG_RUNTIME_DIR
[ ! -e "$HOME/hive" ] || { echo "~/hive is here already"; exit 2; }
r=$HOME/hive; mkdir -p "$HOME/.local/bin" "$HOME/.config/systemd/user" "$HOME/.config/hive" "$r/.hive/kb" "$r/.hive/chats" "$r/.hive/logins" "$r/projects/garden"
printf '#!/bin/sh\n# hive-standalone-build\n[ "${1:-}" != daemon ] || exec sleep infinity\necho "$*" >> "$HOME/old-hive-called"\n' > "$HOME/.local/bin/hive"; chmod +x "$HOME/.local/bin/hive"
printf '[Unit]\nDescription=old Hive stand-in\n[Service]\nExecStart=%%h/.local/bin/hive daemon\n[Install]\nWantedBy=default.target\n' > "$HOME/.config/systemd/user/hive.service"
echo "$r" > "$HOME/.config/hive/workspace"; echo OLD-SIGN-IN > "$r/.hive/logins/x"; echo '{"model":"m"}' > "$r/.hive/config.json"; echo "the beans go in after the frost" > "$r/.hive/kb/beans.md"
printf '%s\n' '{"id":"1","from":"p","name":"Pat","text":"plan the garden","at":"2026-05-01T10:00:00Z"}' > "$r/.hive/chats/main.jsonl"
printf '%s\n' '{"seq":1,"at":"2026-05-01T10:00:00Z","kind":"project.created","data":{"name":"garden","goals":"beans by June"}}' > "$r/.hive/events.jsonl"
echo "rows of beans" > "$r/projects/garden/plan.txt"
if command -v git >/dev/null; then cd "$r/projects/garden"; git init -q -b main; git add plan.txt; git -c user.name=t -c user.email=t@t.invalid commit -qm "the first plan"; cd; fi
! systemctl --user daemon-reload 2>/dev/null || systemctl --user enable --now hive.service 2>/dev/null || true
echo "an old Hive stands in $r, its service: $(systemctl --user is-active hive.service 2>/dev/null || true)"

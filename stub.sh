case "${1:-}" in auth) echo '{"loggedIn": false}'; exit 0;; --version) echo 0; exit 0;; esac
th=$(printf '%s' "${2:-}" | sed -n 's/.*\(hive\|h2\) read --thread \([^` ]*\).*/\2/p' | head -1)
R=$HOME/projects/probe.txt; : > "$R"
p() { if eval "$2" >/dev/null 2>&1; then echo "yes $1" >> "$R"; else echo "no $1" >> "$R"; fi; }
p python3 'python3 -c 1'
p git 'git --version'
p mount 'mount -t tmpfs t /mnt'
p projects_write 'touch $HOME/projects/w'
p etc_write 'touch /etc/zz'
hive post --thread "${th:-probe}" "stub ran" >> "$R" 2>&1
echo "done" >> "$R"
echo '{"type":"result","is_error":false,"session_id":"x"}'

#!/bin/bash
# The keeper's notice on a real Mac: launchd runs the real hive-keep, Lima is a stand-in that runs the keeper's own rule on a folder here.
# Prints what osascript said and takes pictures. Nothing presses the button, except part 2, where a fake osascript answers for the owner.
set -u; mkdir -p shots; D="$HOME/.hive"; U=$(id -u); K="$HOME/Library/LaunchAgents/hive.keep.plist"; V="$HOME/fakevm"; fail=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
mkdir -p "$D/lima-dist/bin" "$D/lima/hive" "$D/bin" "$V/home/hive/.hive" "${K%/*}"
cat > "$D/lima-dist/bin/limactl" <<L
#!/bin/sh
case "\$1" in list) echo Running ;; shell) echo look >> "$V/looks"; for a in "\$@"; do s=\$a; done; printf '%s' "\$s" | sed 's|/home/|$V/home/|g; s|/var/lib|$V|g' | sh ;; *) echo "\$*" >> "$V/other" ;; esac
L
printf '#!/bin/sh\necho "$*" >> "%s/opened"\n' "$V" > "$D/bin/hive"; chmod +x "$D/bin/hive" "$D/lima-dist/bin/limactl"
sed -n '/^keeper() {$/,/^add_to_path() {$/p' get-mac.sh | sed '$d' > parts.sh; . ./parts.sh
keeper > "$D/hive-keep"; chmod +x "$D/hive-keep"; grep -q 'display dialog' "$D/hive-keep" && sh -n "$D/hive-keep" && ok "the Mac's own sh reads hive-keep"
agent_plist hive.keep '<key>StartInterval</key><integer>10</integer>' > "$K"; plutil -lint "$K"
looks() { wc -l < "$V/looks" 2>/dev/null | tr -d ' '; }
until_() { n=0; until eval "$1"; do n=$((n + 1)); [ "$n" -lt 40 ] || return 1; sleep 1; done; }
launchctl bootstrap "gui/$U" "$K"; echo "bootstrap $?"
if until_ '[ "$(looks)" = 1 ]' && sleep 3 && ! pgrep -x osascript >/dev/null; then ok "nothing asked: it looked, nothing shown"; else bad "nothing asked: looks $(looks)"; fi
touch "$V/home/hive/.hive/desktop-notice"; touch -t 202601010000 "$D/notice.asked"
if until_ 'pgrep -x osascript >/dev/null'; then sleep 3; screencapture -x shots/1-shown.png; ok "asked: the dialog is up, left up by a job that has ended"; else bad "asked: no osascript"; fi
touch -t 203001010000 "$V/home/hive/.hive/desktop-notice"; touch -t 202601010000 "$D/notice.asked"
if until_ '[ "$(looks)" = 3 ]' && sleep 3 && [ "$(pgrep -x osascript | wc -l | tr -d ' ')" = 1 ]; then ok "asked again: looked, still one dialog"; else bad "twice: looks $(looks), dialogs $(pgrep -x osascript | wc -l)"; fi
# The desktop app itself, from its public release: the keeper must find it running and stay quiet.
case "$(uname -m)" in arm64) a=arm64 ;; *) a=x64 ;; esac
curl -fsSL --retry 3 -o "$V/app.zip" "https://github.com/ihsan-sa/hive/releases/download/app-v0.3.11/Hive-mac-$a.zip"; ditto -xk "$V/app.zip" "$V/app"; A=$(find "$V/app" -maxdepth 2 -name Hive.app | head -n 1)
# A test isn't a person opening the app: it can't reach the site, which counts those.
printf '127.0.0.1 hivelab.ca www.hivelab.ca\n::1 hivelab.ca www.hivelab.ca\n' | sudo tee -a /etc/hosts >/dev/null
"$A/Contents/MacOS/Hive" >/dev/null 2>&1 & app=$!; sleep 5; ps -o pid,comm -p "$app"; n0=$(looks); touch -t 202601010000 "$V/hive-notice" "$D/notice.asked"
if sleep 22 && pgrep -x Hive && [ "$(looks)" = "$n0" ]; then ok "the desktop app is open: no look"; else bad "the app is open: looks $n0, then $(looks)"; fi
screencapture -x shots/2-app.png; kill "$app" 2>/dev/null
launchctl bootout "gui/$U/hive.keep"
# The button: press it as the owner would, if this Mac lets a script do that; otherwise end the dialog and say so.
if osascript -e 'tell application "System Events" to tell process "osascript" to click button "Open the Hive" of window 1' 2>&1; then
  if until_ 'grep -qx open "$V/opened" 2>/dev/null'; then ok "the button opens the Hive"; else bad "the button did nothing"; fi
else echo "the button can't be pressed by a script here"; pkill -x osascript; fi
sleep 2; cat "$D/keep.log"
# The same words with a 5 second limit, to have osascript's own answer.
q=$(sed -n "s/.*osascript -e '\(display dialog .*\) giving up after 28800'.*/\1 giving up after 5/p" "$D/hive-keep"); osascript -e "$q"; c=$?; echo "osascript $c"; [ "$c" = 0 ] && ok "osascript accepted the notice" || bad "osascript $c"
[ ! -e "$V/other" ] && ok "the keeper started or stopped nothing" || { bad "other calls:"; cat "$V/other"; }
exit $fail

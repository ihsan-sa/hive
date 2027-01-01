#!/bin/bash
# What does a launchd job's osascript put on a Mac's screen: a notification, and a dialog? Takes a picture of each.
set -u; mkdir -p shots; U=$(id -u); A="$HOME/Library/LaunchAgents"; mkdir -p "$A"
sw_vers -productVersion
job() { # label, the AppleScript
  printf '#!/bin/sh\nosascript -e '"'"'%s'"'"' > "$HOME/%s.out" 2>&1; echo "rc $?" >> "$HOME/%s.out"\n' "$2" "$1" "$1" > "$HOME/$1.sh"; chmod +x "$HOME/$1.sh"
  cat > "$A/$1.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>$1</string><key>ProgramArguments</key><array><string>$HOME/$1.sh</string></array><key>RunAtLoad</key><true/></dict></plist>
P
  launchctl bootstrap "gui/$U" "$A/$1.plist"; echo "$1: bootstrap $?"
}
screencapture -x shots/0-before.png
job probe.note 'display notification "Its agents may have stopped. Click the Hive icon." with title "Your Hive needs you"'
sleep 3; screencapture -x shots/1-notification.png; sleep 4; cat "$HOME/probe.note.out"
job probe.note2 'display notification "Its agents may have stopped. Click the Hive icon." with title "Your Hive needs you"'
sleep 2; screencapture -x shots/2-notification-again.png; cat "$HOME/probe.note2.out"
job probe.dialog 'display dialog "Your Hive needs you. Its agents may have stopped, often because the Claude sign-in ended." with title "Hive" buttons {"Later", "Open the Hive"} default button 2 giving up after 20'
sleep 6; screencapture -x shots/3-dialog.png; sleep 20; cat "$HOME/probe.dialog.out"
ls -la shots

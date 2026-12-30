#!/bin/bash
# sudo test/atomic.sh IMAGE RPM [NEWER-RPM] : a Fedora with a read-only system (Silverblue, Bazzite), booted for real in a VM, on a
# throwaway machine with KVM (a CI runner). The system's own published image goes onto a disk with its own `bootc install`,
# so /usr is read-only, /opt is a link into /var and SELinux enforces, none of which a container shows. Then what a person tries:
#   1. `dnf install` of the .rpm, as the download page says for Fedora (printed, not judged)
#   2. the site's install line with --this-account, in an account of its own
#   3. `rpm-ostree install` of the .rpm and a restart, then the app (real.js: to the Hive's web app; deb.js: its menu entry)
#   4. a newer .rpm over the installed one, and a restart (a plain install is refused, it must swap: --uninstall hive-app)
#   5. the install line as the page gives it, which makes a separate user through sudo (passwordless here)
# Prints "ok NAME install line: ..." and "ok NAME rpm-ostree: ..."; exits 1 if either is missing.
# No screen in the VM: the X server is Xvfb in a container inside it, so GNOME and KDE themselves are not tested.
set -u
[ "${HIVE_APP_REAL:-}" = 1 ] && [ "$(id -u)" = 0 ] || { echo "a throwaway machine only: sudo HIVE_APP_REAL=1 test/atomic.sh IMAGE RPM"; exit 2; }
img=$1; rpm=$(readlink -f "$2"); src=$(cd "$(dirname "$0")/.." && pwd); W=${HIVE_VM_DIR:-/var/tmp/atomic}; mkdir -p "$W"
name=$(basename "${img%%:*}"); bad=0
[ -e /dev/kvm ] || { echo "FAILED no /dev/kvm on this machine"; exit 1; }
ssh-keygen -q -t ed25519 -N '' -f "$W/key" <<<y >/dev/null
podman pull -q "$img" || { echo "FAILED pull $img"; exit 1; }
truncate -s 40G "$W/disk.raw"
podman run --rm --privileged --pid=host --security-opt label=disable -v /dev:/dev -v /var/lib/containers:/var/lib/containers -v "$W:/out" "$img" \
  bootc install to-disk --generic-image --via-loopback --filesystem ext4 --karg console=ttyS0 --karg systemd.wants=sshd.service \
  --root-ssh-authorized-keys /out/key.pub /out/disk.raw > "$W/bootc.log" 2>&1 || { echo "FAILED disk install"; tail -30 "$W/bootc.log"; exit 1; }
podman rmi -f "$img" >/dev/null 2>&1
qemu-system-x86_64 -enable-kvm -cpu host -smp 4 -m 8G -bios /usr/share/ovmf/OVMF.fd -drive "file=$W/disk.raw,if=virtio,format=raw" \
  -nic user,model=virtio,hostfwd=tcp:127.0.0.1:2222-:22 -device virtio-rng-pci -display none -serial "file:$W/serial.log" -daemonize -pidfile "$W/pid" || { echo "FAILED vm start"; exit 1; }
trap 'kill "$(cat "$W/pid")" 2>/dev/null' EXIT
O="-i $W/key -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=20"
vm() { ssh $O -p 2222 "$1@127.0.0.1" "$2" </dev/null; }
# up OLD: wait for a boot other than OLD that has lasted 2 minutes, since Bazzite may restart itself on its first start.
up() { local id=
  for _ in $(seq 200); do id=$(vm root 'read -r t _ < /proc/uptime; [ "${t%.*}" -ge 120 ] && cat /proc/sys/kernel/random/boot_id' 2>/dev/null) && [ -n "$id" ] && [ "$id" != "${1:-}" ] && return 0; sleep 4; done
  echo "FAILED the VM never stayed up"; vm root 'uptime; rpm-ostree status; findmnt /boot; systemctl --no-pager --failed; journalctl -b -p warning --no-pager | head -60'; tail -c 4000 "$W/serial.log"; exit 1; }
# staged: is the unit that writes a staged install to disk at shutdown running; finalized: what it said in the boot before this one.
staged() { vm root 'echo "before the restart: $(systemctl show -p Id -p ActiveState -p SubState ostree-finalize-staged.path ostree-finalize-staged.service boot.mount | tr "\n" " "); $(ls /run/ostree/staged-deployment 2>&1)"'; }
finalized() { vm root 'rpm-ostree status | head -30; echo "-- the shutdown before this start:"; journalctl -b -1 --no-pager -u ostree-finalize-staged.service -u ostree-finalize-staged.path -u boot.mount -u boot.automount | tail -30; journalctl --list-boots --no-pager | tail -6'; }
hide() { sed 's/\(http:[^ #?]*\)[#?][^ ]*/\1#(key)/g'; }
up
echo "starts of the VM so far: $(grep -ac 'Linux version' "$W/serial.log")"
vm root '. /etc/os-release; echo "$PRETTY_NAME, booted: $(rpm-ostree status --booted | grep -m1 "●"); SELinux $(getenforce); /usr is $(findmnt -no OPTIONS /usr 2>/dev/null | grep -o "^ro\|^rw" || echo "part of /, $(findmnt -no OPTIONS / | cut -d, -f1)"); /opt -> $(readlink /opt)"
for u in line app; do useradd -m -G wheel $u; install -d -m 700 -o $u -g $u /home/$u/.ssh; install -m 600 -o $u -g $u /dev/stdin /home/$u/.ssh/authorized_keys <<< "'"$(cat "$W/key.pub")"'"; restorecon -R /home/$u/.ssh; loginctl enable-linger $u; done'
scp $O -P 2222 "$rpm" root@127.0.0.1:/var/tmp/Hive-linux-x86_64.rpm && vm root 'chmod 644 /var/tmp/*.rpm' || { echo "FAILED copying the .rpm"; tail -c 4000 "$W/serial.log"; exit 1; }

# An installer's PC has /boot in /etc/fstab, and then it stays mounted. bootc's to-disk writes no fstab, so systemd mounts /boot itself and unmounts it
# after 2 minutes with nobody in it, and rpm-ostreed.service requires boot.mount: it was stopped at the end of an install in runs 52509826923 and
# 52539702842. Here /boot is a folder of the one root partition, so an fstab line with that partition's UUID puts the whole disk at /boot (run 52677222629:
# Bazzite didn't come back from a restart). Turn off only the unmounting, and
# restart to take it up: stopping boot.mount by hand in the running system came before a lost install on Bazzite (run 52685375557).
b=$(vm root 'cat /proc/sys/kernel/random/boot_id')
vm root 'echo "/boot in fstab: $(grep -cs "[[:space:]]/boot[[:space:]]" /etc/fstab)"; systemctl cat boot.automount boot.mount
mkdir -p /etc/systemd/system/boot.automount.d; printf "[Automount]\nTimeoutIdleSec=0\n" > /etc/systemd/system/boot.automount.d/stay.conf; restorecon -R /etc/systemd/system/boot.automount.d
systemctl reboot'; up "$b"
vm root 'ls /boot; findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS /boot
sleep 150; echo "after 150 s idle: boot.mount $(systemctl is-active boot.mount), $(systemctl show -p TimeoutIdleUSec boot.automount)"
[ "$(systemctl is-active boot.mount)" = active ] && [ -e /boot/loader ] && [ ! -e /boot/ostree/repo ]' && echo "ok $name /boot stays mounted" || { echo "FAILED $name /boot still unmounts itself, or is the wrong folder"; bad=1; }

echo "== 1. dnf install, as the page says for Fedora"
vm root 'cd /var/tmp; dnf install -y ./Hive-linux-x86_64.rpm 2>&1 | tail -15; echo "dnf ended with ${PIPESTATUS[0]}; hive-app: $(rpm -q hive-app)"'

check='cd ~/hive/core && HOME=$HOME/hive python3 -c "import json,sandbox; print(json.dumps(sandbox.check()))"'
echo "== 2. the install line, in this account"
vm line 'set -o pipefail; curl -fsSL https://hivelab.ca/install.sh | HIVE_ACCEPT=1 HIVE_REPORT=0 sh -s -- --this-account > ~/out.txt 2>&1; echo "install line ended with $?"'
vm line 'cat ~/out.txt' | hide
if vm line 'a=$(sed -n "s/^  \(http:[^ ]*\).*/\1/p" ~/out.txt | head -n 1); [ -n "$a" ] && p=$(curl -fsSL -m 20 "$a") && [ ${#p} -gt 500 ]'; then echo "ok $name install line: the web app answers"
else echo "FAILED $name install line"; vm line 'tail -40 ~/.hive-install.log; systemctl --user --no-pager --failed'; bad=1; fi
echo "sandbox check: $(vm line "$check")"
vm root 'loginctl disable-linger line'

echo "== 3. rpm-ostree install, a restart, and the app"
b=$(vm root 'cat /proc/sys/kernel/random/boot_id')
vm root 'cd /var/tmp; rpm-ostree install -y ./Hive-linux-x86_64.rpm 2>&1 | tail -15; exit ${PIPESTATUS[0]}' || { echo "FAILED $name rpm-ostree install"; exit 1; }
staged; vm root 'systemctl reboot'; up "$b"
vm root 'echo "after the restart: $(rpm -q hive-app); $(ls -ld /opt/Hive); $(command -v hive-app)"'
vm root 'rpm -q hive-app >/dev/null' || { echo "FAILED $name rpm-ostree: the install was gone after the restart, so nothing after this can be tested"; finalized; exit 1; }
tar -C "$src" --exclude=./dist --exclude=./newer --exclude=./.git -cf - . | ssh $O -p 2222 root@127.0.0.1 'mkdir -p /var/src && tar -xf - -C /var/src && chmod -R a+rX /var/src
mkdir -p /var/testnode && curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | tar -xJ -C /var/testnode --strip-components=1
podman run -d --name x --network=host registry.fedoraproject.org/fedora:45 sh -c "dnf install -y -q xorg-x11-server-Xvfb >/dev/null 2>&1; exec Xvfb :99 -screen 0 1280x1024x24 -ac -listen tcp" >/dev/null
for _ in $(seq 60); do (: < /dev/tcp/127.0.0.1/6099) 2>/dev/null && break; sleep 2; done; (: < /dev/tcp/127.0.0.1/6099) && echo "a screen is up"'
E='export DISPLAY=127.0.0.1:99 XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus NODE_PATH=/var/src/node_modules; cd ~;'
if vm app "$E HIVE_APP_REAL=1 HIVE_REPORT=0 HIVE_REAL_MINUTES=20 /var/testnode/bin/node /var/src/test/real.js /opt/Hive/hive-app" 2>&1 | hide | tee "$W/real.txt"; [ "${PIPESTATUS[0]}" = 0 ]; then echo "ok $name rpm-ostree: the app installed the Hive and ended at its web app"
else echo "FAILED $name rpm-ostree: the app"; vm app 'tail -40 ~/.hive-install.log; systemctl --user --no-pager --failed'; vm root 'ausearch -m avc -ts boot 2>/dev/null | tail -20'; bad=1; fi
if vm app "$E /var/testnode/bin/node /var/src/test/deb.js" 2>&1 | hide; [ "${PIPESTATUS[0]}" = 0 ]; then echo "ok $name menu entry: opens the app at the Hive"; else echo "FAILED $name menu entry"; bad=1; fi
echo "sandbox check: $(vm app "$check")"

echo "== 4. a newer .rpm over the old one"
if [ -n "${3:-}" ]; then
  b=$(vm root 'cat /proc/sys/kernel/random/boot_id')
  scp $O -P 2222 "$3" root@127.0.0.1:/var/tmp/newer.rpm; vm root 'cd /var/tmp; echo "/boot unmounts itself: $(systemctl show -p ActiveState -p TimeoutIdleUSec boot.automount | tr "\n" " "); rpm-ostreed needs: $(systemctl show -p Requires -p RequiresMountsFor rpm-ostreed.service | tr "\n" " ")"
    echo "a plain install: $(rpm-ostree install -y ./newer.rpm 2>&1 | tail -3)"; rpm-ostree install -y --uninstall hive-app ./newer.rpm > up.log 2>&1; tail -6 up.log
    if grep -q "Bus owner changed" up.log; then journalctl -b -n 60 --no-pager | grep -E "boot\.|/boot|rpm-ostreed.service"; fi'
  staged; vm root 'systemctl reboot'; up "$b"; v=$(vm root 'rpm -q hive-app'); want=$(rpm -qp --qf '%{NAME}-%{VERSION}-%{RELEASE}.%{ARCH}' "$3" 2>/dev/null)
  if [ "$v" = "$want" ]; then echo "ok $name update: $v after the restart"; else echo "FAILED $name update: $v, not $want"; finalized; bad=1; fi
fi

echo "== 5. the install line without --this-account: a separate user, through sudo"
vm root 'loginctl disable-linger app; loginctl terminate-user app; useradd -m -G wheel sep; install -d -m 700 -o sep -g sep /home/sep/.ssh; install -m 600 -o sep -g sep /home/app/.ssh/authorized_keys /home/sep/.ssh/; restorecon -R /home/sep/.ssh; echo "sep ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/sep' 2>/dev/null
vm sep 'set -o pipefail; curl -fsSL https://hivelab.ca/install.sh | HIVE_ACCEPT=1 HIVE_REPORT=0 sh > ~/out.txt 2>&1; echo "install line ended with $?"'
vm sep 'tail -15 ~/out.txt' | hide
if vm sep 'a=$(sed -n "s/^  \(http:[^ ]*\).*/\1/p" ~/out.txt | head -n 1); [ -n "$a" ] && p=$(curl -fsSL -m 20 "$a") && [ ${#p} -gt 500 ]'; then echo "ok $name install line, separate user: the web app answers"
else echo "FAILED $name install line, separate user"; vm root 'tail -40 /home/*/.hive-install.log /root/.hive-install.log 2>/dev/null; systemctl --no-pager --failed'; bad=1; fi
echo "SELinux refusals of the Hive or its app: $(vm root 'ausearch -m avc -ts boot 2>/dev/null | grep -ciE "hive|bwrap|claude"')"
exit $bad

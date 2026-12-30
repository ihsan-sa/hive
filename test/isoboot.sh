#!/bin/bash
# sudo test/isoboot.sh OLD-RPM NEW-RPM : a PC set up by Bazzite's own installer, in a VM on a throwaway machine with KVM (a CI runner).
# Is /boot in its /etc/fstab, so it stays mounted during an app update? test/atomic.sh can't tell: it writes the disk with `bootc install`.
#   1. boot the live ISO that bazzite.gg offers, with the ISO's own kernel and options
#   2. run the installer on it (Anaconda) with Bazzite's own settings file. We add only the answers a person clicks: wipe this disk,
#      automatic partitions, language, time zone, a user. The partitions and /etc/fstab stay the installer's.
#   3. boot the installed disk, print /boot's line in /etc/fstab, leave it idle for 150 s, install the old app, restart, update it, restart
# Prints "ok iso ..." for each part, exits 1 if one fails.
set -u
[ "${HIVE_APP_REAL:-}" = 1 ] && [ "$(id -u)" = 0 ] || { echo "a throwaway machine only: sudo HIVE_APP_REAL=1 test/isoboot.sh OLD-RPM NEW-RPM"; exit 2; }
old=$(readlink -f "$1"); new=$(readlink -f "$2"); W=${HIVE_VM_DIR:-/var/tmp/isoboot}; mkdir -p "$W"; bad=0
URL=${ISO_URL:-https://download.bazzite.gg/bazzite-stable-live-amd64.iso}
[ -e /dev/kvm ] || { echo "FAILED no /dev/kvm on this machine"; exit 1; }
ssh-keygen -q -t ed25519 -N '' -f "$W/key" <<<y >/dev/null
O="-i $W/key -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=20"
vm() { ssh $O -p 2222 root@127.0.0.1 "$1" </dev/null; }
# systemd puts this key in root's account at each start (ssh.authorized_keys.root), so the installer's own settings need no change for it.
cred="type=11,value=io.systemd.credential.binary:ssh.authorized_keys.root=$(base64 -w0 < "$W/key.pub")"
start() { qemu-system-x86_64 -enable-kvm -cpu host -smp 4 -m 12G -bios /usr/share/ovmf/OVMF.fd -drive "file=$W/disk.raw,if=virtio,format=raw,discard=unmap" \
  -nic user,model=virtio,hostfwd=tcp:127.0.0.1:2222-:22 -device virtio-rng-pci -display none -monitor "unix:$W/mon,server,nowait" -smbios "$cred" -daemonize -pidfile "$W/pid" "$@" || { echo "FAILED vm start"; exit 1; }; }
stop() { local p; p=$(cat "$W/pid" 2>/dev/null) || return 0; vm 'systemctl poweroff' >/dev/null 2>&1; for _ in $(seq 60); do kill -0 "$p" 2>/dev/null || return 0; sleep 2; done; kill "$p"; sleep 3; }
trap 'kill "$(cat "$W/pid")" 2>/dev/null' EXIT
# up SECONDS OLD: wait for a boot other than OLD that has lasted SECONDS (Bazzite may restart itself on its first start).
up() { local id=
  for _ in $(seq 200); do id=$(vm "read -r t _ < /proc/uptime; [ \"\${t%.*}\" -ge $1 ] && cat /proc/sys/kernel/random/boot_id" 2>/dev/null) && [ -n "$id" ] && [ "$id" != "${2:-}" ] && return 0; sleep 4; done
  echo "FAILED the VM never came up"; tail -c 4000 "$W/serial.log"
  echo "screendump $W/screen.ppm" | socat - "UNIX-CONNECT:$W/mon" >/dev/null 2>&1; sleep 2; exit 1; }

echo "== 1. the live ISO"
curl -fSL --retry 5 -C - -sS -o "$W/b.iso" "$URL" || { echo "FAILED download"; exit 1; }
ls -l "$W/b.iso"; sha256sum "$W/b.iso"; blkid "$W/b.iso"
osirrox -indev "$W/b.iso" -extract /images/pxeboot/vmlinuz "$W/vmlinuz" -extract /images/pxeboot/initrd.img "$W/initrd.img" 2>&1 | tail -3
label=$(blkid -s LABEL -o value "$W/b.iso"); truncate -s 64G "$W/disk.raw"
start -cdrom "$W/b.iso" -serial "file:$W/serial.log" -kernel "$W/vmlinuz" -initrd "$W/initrd.img" \
  -append "root=live:CDLABEL=$label enforcing=0 rd.live.image console=ttyS0 systemd.wants=sshd.service"
up 40
vm '. /etc/os-release; echo "live: $PRETTY_NAME, $(rpm -q anaconda-core anaconda-live | tr "\n" " ")"; [ -d /sys/firmware/efi ] && echo "started by UEFI"; free -m | sed -n 2p; lsblk; cat /etc/anaconda/profile.d/*bazzite* 2>/dev/null; echo "-- the settings file:"; cat /usr/share/anaconda/interactive-defaults.ks; echo "-- how the Install icon starts it:"; grep -v "^ *#" "$(command -v liveinst)" | head -150'

echo "== 2. the installer, on an empty disk"
vm 'cp /usr/share/anaconda/interactive-defaults.ks /root/ks.cfg; cat >> /root/ks.cfg <<"KS"

# The answers a person clicks:
zerombr
clearpart --all --initlabel --drives=vda
autopart
lang en_US.UTF-8
keyboard us
timezone Etc/UTC --utc
rootpw --lock
user --name=person --groups=wheel --plaintext --password=person
%post
systemctl enable sshd.service
%end
KS
grep -q "^user --name=person" /root/ks.cfg && echo "answers added"
# On a live system Anaconda skips a file named with --kickstart (find_kickstart in startup_utils.py). Drop that one condition, here only.
f=$(python3 -c "import pyanaconda.startup_utils as s; print(s.__file__)"); sed -i "s/if options.ksfile and not options.liveinst:/if options.ksfile:/" "$f"; rm -f "${f%/*}"/__pycache__/startup_utils.*
grep -n "if options.ksfile:" "$f"'
# The Install icon starts it through pkexec: the live user is in PKEXEC_UID and liveinst copies that user's session settings in. Same here.
timeout 2700 ssh $O -p 2222 root@127.0.0.1 'export PKEXEC_UID=$(id -u liveuser)
readarray -t e < <(runuser -u liveuser -- env XDG_RUNTIME_DIR=/run/user/$PKEXEC_UID systemctl --user show-environment); for v in "${e[@]}"; do export "${v?}"; done
export DBUS_SESSION_BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS/user\/0/user\/$PKEXEC_UID} HOME=$(getent passwd liveuser | cut -d: -f6); echo "session: ${#e[@]} settings, $DBUS_SESSION_BUS_ADDRESS"
anaconda --liveinst --cmdline --kickstart=/root/ks.cfg 2>&1; echo "installer ended with $?"' </dev/null > "$W/inst.log"; tail -40 "$W/inst.log"
if ! grep -q "installer ended with 0$" "$W/inst.log"; then echo "FAILED iso installer"; vm 'tail -60 /tmp/anaconda.log; echo "-- program"; tail -40 /tmp/program.log; echo "-- storage"; tail -20 /tmp/storage.log; ls /tmp; cat /tmp/anaconda-tb-* 2>/dev/null | head -60; df -h; free -m'; exit 1; fi
echo "-- the partitions it chose:"; vm 'lsblk -o NAME,SIZE,FSTYPE,LABEL,PARTTYPENAME /dev/vda; grep -iE "default_scheme|autopart|/boot" /tmp/storage.log | head -15'
stop; rm -f "$W/b.iso"; fstrim -v / 2>/dev/null; df -h / | tail -1

echo "== 3. the installed PC"
start -serial "file:$W/serial2.log"; mv -f "$W/serial.log" "$W/serial-live.log"; ln -s serial2.log "$W/serial.log"
up 120
vm '. /etc/os-release; echo "installed: $PRETTY_NAME, booted $(rpm-ostree status --booted | grep -m1 "●")"; echo "-- /etc/fstab:"; cat /etc/fstab; echo "-- /boot now:"; findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS /boot; systemctl cat boot.automount boot.mount 2>&1 | head -40; systemctl show -p Requires -p RequiresMountsFor rpm-ostreed.service'
if vm 'grep -qE "^[^#[:space:]]+[[:space:]]+/boot[[:space:]]" /etc/fstab'; then echo "ok iso fstab: the installer wrote a /boot line"; else echo "NOTE iso fstab: no /boot line"; fi
scp $O -P 2222 "$old" root@127.0.0.1:/var/tmp/old.rpm && scp $O -P 2222 "$new" root@127.0.0.1:/var/tmp/new.rpm || { echo "FAILED copying the .rpm"; exit 1; }
idle() { vm 'sleep 150; echo "after 150 s idle: boot.mount $(systemctl is-active boot.mount), boot.automount $(systemctl is-active boot.automount)"'; }
# step NAME RPM COMMAND: the app command, after 150 s idle, then is /boot still mounted, and is RPM there after a restart
step() { local b v want; idle; vm "cd /var/tmp; $3 > out.log 2>&1; r=\$?; tail -6 out.log; exit \$r" || { echo "FAILED iso $1: rpm-ostree"; bad=1; }
  if [ "$(vm 'systemctl is-active boot.mount')" = active ]; then echo "ok iso $1: /boot still mounted at the end"; else echo "FAILED iso $1: /boot was unmounted"; bad=1; fi
  b=$(vm 'cat /proc/sys/kernel/random/boot_id'); vm 'systemctl reboot'; up 60 "$b"; v=$(vm 'rpm -q hive-app'); want=$(rpm -qp --qf '%{NAME}-%{VERSION}-%{RELEASE}.%{ARCH}' "$2" 2>/dev/null)
  if [ "$v" = "$want" ]; then echo "ok iso $1: $v after the restart"; else echo "FAILED iso $1: $v, not $want"; vm 'rpm-ostree status | head -30; journalctl -b -1 --no-pager -u ostree-finalize-staged.service -u boot.mount | tail -30'; bad=1; fi; }
step install "$old" 'rpm-ostree install -y ./old.rpm'
step update "$new" 'rpm-ostree install -y --uninstall hive-app ./new.rpm'
exit $bad

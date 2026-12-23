#!/bin/bash
# sudo test/desktop.sh boot IMAGE RPM NAME | step NAME N : a Fedora Atomic system booted in a VM with its own desktop
# (GNOME or KDE), driven from outside through QEMU: screenshots, mouse and keys. A CI runner with KVM only.
# `boot` makes the VM, logs the account "person" (password "test", in wheel) into the desktop and leaves the .rpm in
# Downloads. `step N` waits for test/cmd/NAME/N.txt on the test branch, does it and leaves what it saw in $W/out/N.
# A line: click X Y | dclick X Y | rclick X Y | type TEXT | key KEYS (as qemu's sendkey) | sleep S | shot | vm CMD (root) | end
set -u
[ "${HIVE_APP_REAL:-}" = 1 ] && [ "$(id -u)" = 0 ] || { echo "a throwaway machine only"; exit 2; }
W=/var/tmp/desk; mkdir -p "$W/out"
O="-i $W/key -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=20"
vm() { timeout 600 ssh $O -p 2222 "root@127.0.0.1" "$1" </dev/null; }
up() { local id=
  for _ in $(seq 200); do id=$(vm 'read -r t _ < /proc/uptime; [ "${t%.*}" -ge 90 ] && cat /proc/sys/kernel/random/boot_id' 2>/dev/null) && [ -n "$id" ] && [ "$id" != "${1:-}" ] && return 0; sleep 4; done
  echo "FAILED the VM never stayed up"; tail -c 4000 "$W/serial.log"; exit 1; }
hide() { sed 's/\(http:[^ #?]*\)[#?][^ ]*/\1#(key)/g'; }

if [ "$1" = boot ]; then
  img=$2; rpm=$(readlink -f "$3")
  ssh-keygen -q -t ed25519 -N '' -f "$W/key" <<<y >/dev/null
  podman pull -q "$img" || exit 1
  truncate -s 40G "$W/disk.raw"
  # ESP, a /boot partition and the root, as the Fedora installer lays a disk out: `bootc install to-disk` makes no
  # separate /boot, and there ostree cannot remount it, so a staged `rpm-ostree install` is lost at the reboot
  t=$W/target; mkdir -p "$t"
  printf 'label: gpt\nsize=1M, type=21686148-6449-6E6F-744E-656564454649\nsize=600M, type=U\nsize=2G, type=BC13C2FF-59E6-4262-A352-B275FD6F7172\ntype=4F68BCE3-E8CD-4DB1-96E7-FBCAF984B709\n' | sfdisk -q "$W/disk.raw" || exit 1
  d=$(losetup -fP --show "$W/disk.raw") || exit 1; udevadm settle
  mkfs.vfat -F32 "${d}p2" >/dev/null && mkfs.ext4 -qF "${d}p3" && mkfs.ext4 -qF -O verity "${d}p4" || exit 1
  mount "${d}p4" "$t" && mkdir "$t/boot" && mount "${d}p3" "$t/boot" && mkdir "$t/boot/efi" && mount "${d}p2" "$t/boot/efi" || exit 1
  podman run --rm --privileged --pid=host --security-opt label=disable -v /dev:/dev -v /var/lib/containers:/var/lib/containers -v "$W:/out" -v "$t:/target:rshared" "$img" \
    bootc install to-filesystem --generic-image --karg console=ttyS0 --karg systemd.wants=sshd.service \
    --root-mount-spec "UUID=$(blkid -s UUID -o value "${d}p4")" --boot-mount-spec "UUID=$(blkid -s UUID -o value "${d}p3")" \
    --root-ssh-authorized-keys /out/key.pub /target > "$W/bootc.log" 2>&1 || { tail -30 "$W/bootc.log"; exit 1; }
  umount -R "$t" && losetup -d "$d" || exit 1
  podman rmi -f "$img" >/dev/null 2>&1
  qemu-system-x86_64 -enable-kvm -cpu host -smp 4 -m 8G -bios /usr/share/ovmf/OVMF.fd -drive "file=$W/disk.raw,if=virtio,format=raw" \
    -nic user,model=virtio,hostfwd=tcp:127.0.0.1:2222-:22 -device virtio-rng-pci -device virtio-vga,xres=1280,yres=800 \
    -device qemu-xhci -device usb-tablet -display none -qmp "unix:$W/qmp,server,nowait" -serial "file:$W/serial.log" -daemonize || exit 1
  up
  scp $O -P 2222 "$rpm" root@127.0.0.1:/var/tmp/Hive-linux-x86_64.rpm || exit 1
  vm 'useradd -m -G wheel -c Person person; echo person:test | chpasswd
    h=/var/home/person; mkdir -p $h/Downloads $h/.config; echo yes > $h/.config/gnome-initial-setup-done
    cp /var/tmp/Hive-linux-x86_64.rpm $h/Downloads/; chown -R person:person $h; restorecon -R $h
    mkdir -p /etc/gdm /etc/sddm.conf.d /etc/plasmalogin.conf.d /etc/dconf/db/local.d
    printf "[daemon]\nAutomaticLoginEnable=True\nAutomaticLogin=person\n" > /etc/gdm/custom.conf
    printf "[Autologin]\nUser=person\nSession=plasma\n" | tee /etc/sddm.conf.d/zz-auto.conf > /etc/plasmalogin.conf.d/zz-auto.conf
    printf "[org/gnome/desktop/session]\nidle-delay=uint32 0\n[org/gnome/desktop/screensaver]\nlock-enabled=false\n[org/gnome/shell]\nwelcome-dialog-last-shown-version=\"999\"\n" > /etc/dconf/db/local.d/00-test
    sed -i "s/\"999\"/\x27999\x27/" /etc/dconf/db/local.d/00-test; dconf update
    printf "[Daemon]\nAutolock=false\nLockOnResume=false\n" > /etc/xdg/kscreenlockerrc
    . /etc/os-release; echo "$PRETTY_NAME"'
  b=$(vm 'cat /proc/sys/kernel/random/boot_id'); vm 'systemctl reboot'; up "$b"; sleep 60
  exit 0
fi

name=$2; n=$3; k=0; out=$W/out/$n; mkdir -p "$out"
[ -e "$W/ended" ] && exit 0
[ -S "$W/qmp" ] || { echo "no VM: the boot step failed"; exit 1; }
[ -d "$W/cmds" ] || git clone -q --depth 1 -b test-desktop-app "https://github.com/$GITHUB_REPOSITORY" "$W/cmds"
f=test/cmd/$GITHUB_RUN_ID/$name/$n.txt
for _ in $(seq 180); do
  git -C "$W/cmds" fetch -q --depth 1 origin test-desktop-app && git -C "$W/cmds" show "FETCH_HEAD:$f" > "$W/cmd" 2>/dev/null && break
  : > "$W/cmd"; sleep 5
done
[ -s "$W/cmd" ] || { echo "nothing to do after 15 minutes"; touch "$W/ended"; exit 0; }
qmp() { python3 -I "$(dirname "$0")/qmp.py" "$W/qmp" "$@"; }
while IFS= read -r line; do
  echo "> $line"; a=${line#* }
  case ${line%% *} in
    click|dclick|rclick) qmp ${line%% *} $a ;;
    type) qmp type "$a" ;;
    key) qmp key $a ;;
    sleep) sleep "$a" ;;
    shot) qmp shot "$out/$((++k)).png" ;;
    vm) vm "$a" 2>&1 | hide | tee -a "$out/log.txt" ;;
    end) touch "$W/ended" ;;
  esac
done < "$W/cmd"
sleep 3; qmp shot "$out/last.png" || { echo "--- no screenshot: the VM, the runner and its console"; pgrep -c qemu-system; df -h /var/tmp; free -m; dmesg | grep -i -E "oom|qemu|no space" | tail -8; tail -c 3000 "$W/serial.log" | tr -d '\r'; } 2>&1 | hide | tee -a "$out/log.txt"
chmod -R a+rX "$W/out"

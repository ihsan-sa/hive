#!/bin/bash
# On a GitHub Mac (macos-15-intel): what can be seen from the Mac when only a Lima VM's own process dies? Plain Lima, no Hive.
#   bash mac-vm-probe.sh path/to/get-mac.sh   (reads Lima's version and checksum there)
V=$(sed -n 's/^LIMA_VERSION=//p' "$1" | tr -d '"' | head -1); S=$(sed -n 's/^LIMA_SHA_X86_64=//p' "$1" | tr -d '"' | head -1)
curl -fsSL -o l.tgz "https://github.com/lima-vm/lima/releases/download/v$V/lima-$V-Darwin-x86_64.tar.gz"; echo "$S  l.tgz" | shasum -a 256 -c || exit 1
mkdir l; tar xzf l.tgz -C l; L=$PWD/l/bin/limactl; export LIMA_HOME=$HOME/lm
"$L" start --tty=false --name=hive --vm-type=vz --cpus=2 --memory=2 --containerd=none template:default > start.log 2>&1 || { tail -20 start.log; exit 1; }
look() {
  echo "--- $(date -u +%T) $1: status $("$L" list hive --format '{{.Status}}')"; ls -l "$LIMA_HOME/hive" | awk '{print $5,$NF}' | tr '\n' ';'; echo
  pgrep -lf 'hostagent|Virtualization.VirtualMachine' | cut -c1-120
  for f in "$LIMA_HOME"/hive/*disk*; do echo "$f held by:"; time lsof -F pcn -- "$f" 2>&1 | head -12; done
  perl -e 'alarm shift; exec @ARGV' 10 "$L" shell --workdir / hive true; echo "shell rc $?"
  tail -n 4 "$LIMA_HOME/hive/ha.stderr.log" | cut -c1-220
}
look up; pkill -9 -f com.apple.Virtualization.VirtualMachine; sleep 5; look "VM process killed"; sleep 45; look "50 s later"
date -u +%T; "$L" start --tty=false hive 2>&1 | tail -3; echo "start alone rc $?"; time "$L" stop -f hive 2>&1 | tail -3; time "$L" start --tty=false hive 2>&1 | tail -2; look "after stop -f and start"

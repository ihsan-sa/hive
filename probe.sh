# What a restarted Linux looks like to the starter: the same boot id? was a service told to stop, or just gone?
echo "boot id $(cat /proc/sys/kernel/random/boot_id) | pid 1 began at $(cut -d' ' -f22 /proc/1/stat) | told to stop: $(cat /var/tmp/got-term 2>/dev/null || echo no)"
rm -f /var/tmp/got-term
[ "$1" != start ] || systemd-run --quiet --unit probe-term sh -c 'trap "date +%T > /var/tmp/got-term; sync; exit 0" TERM; while :; do sleep 1; done'

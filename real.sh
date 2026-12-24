# bash real.sh, as root in the machine: the website's one line by bob, who has sudo; then real.py as the Hive's user.
. /etc/os-release; echo "RESULT --   $PRETTY_NAME, claude at $(readlink -f "$(command -v claude)" | cut -d/ -f4 | cut -d- -f2-)"
E="HIVE_PLAIN=1 HIVE_CODEX=0 HIVE_VOICE=0 HIVE_ACCEPT=1 HIVE_RETRY_WAIT=1"
su - bob -c "cat /tmp/repo/get.sh | env $E HIVE_REPORT=0 HIVE_REPO=/tmp/repo HIVE_USER=hive sh" > /tmp/out 2>&1; rc=$?
tail -n 30 /tmp/out | cut -c1-300 | sed 's#http://localhost[^ ]*#(address)#g; s#http://127[^ ]*#(address)#g; s/^/     | /'
[ $rc = 0 ] && echo "RESULT ok   the one line finished" || { echo "RESULT FAIL the one line stopped with $rc"; exit 1; }
sleep 8; cp /tmp/real.py /home/hive/real.py; chown hive: /home/hive/real.py
su - hive -c 'export XDG_RUNTIME_DIR=/run/user/$(id -u); python3 ~/real.py'

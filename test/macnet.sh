#!/bin/bash
# test/macnet.sh : the Mac's network in one block, for the Intel runner before and after the Hive's real install.
# Its resolvers, default route, bridge interfaces (a VM network on the runner's own 192.168.64.0/24 would shadow its
# gateway), and whether github.com and hivelab.ca resolve and answer. Prints `ok mac net` or `no mac net: WHAT`.
set -u
echo "nameservers: $(scutil --dns 2>/dev/null | awk '/nameserver\[/ {print $3}' | sort -u | tr '\n' ' ')"
echo "default route: $(route -n get default 2>/dev/null | awk '/gateway|interface/ {printf "%s ", $2}')"
echo "inet addresses: $(ifconfig 2>/dev/null | awk '/^[a-z]/ {i=$1} /inet / {printf "%s%s ", i, $2}')"
netstat -rn -f inet 2>/dev/null | awk 'NR<=4 || /192\.168\.64/' | sed 's/^/  /'
bad=""
for h in github.com hivelab.ca; do
  ip=$(dscacheutil -q host -a name "$h" 2>/dev/null | awk '/ip_address/ {print $2; exit}')
  code=$(curl -s -o /dev/null -m 15 -w '%{http_code}' "https://$h/" 2>/dev/null)
  echo "$h: ${ip:-no address}, https $code"
  [ -n "$ip" ] && [ "$code" != 000 ] || bad="$bad $h"
done
[ -z "$bad" ] && echo "ok mac net" || echo "no mac net:$bad"

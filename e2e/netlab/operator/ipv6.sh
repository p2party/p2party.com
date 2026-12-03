#!/usr/bin/env bash
set -euo pipefail
id=${NETLAB_ID:?}; owner=/run/p2party-netlab-$id
[[ $id =~ ^p2pl-[a-zA-Z0-9]{4,24}$ && -f $owner/$id-internet ]]
for side in a b c; do
 case $side in a) n=1 ;; b) n=2 ;; c) n=3 ;; esac
 lan="2001:2:$n:1"; wan="2001:2:$n:2"
 ip -n "$id-$side" -6 addr add "$lan::2/64" dev eth0 nodad
 ip -n "$id-r$side" -6 addr add "$lan::1/64" dev lan nodad
 ip -n "$id-r$side" -6 addr add "$wan::1/64" dev wan nodad
 ip -n "$id-internet" -6 addr add "$wan::2/64" dev "$side" nodad
 ip netns exec "$id-r$side" sysctl -qw net.ipv6.conf.all.forwarding=1
 ip -n "$id-$side" -6 route add default via "$lan::1"
 ip -n "$id-r$side" -6 route add default via "$wan::2"
 ip -n "$id-internet" -6 route add "$lan::/64" via "$wan::1"
done
ip netns exec "$id-internet" sysctl -qw net.ipv6.conf.all.forwarding=1
if ip -n "$id-internet" -6 route get 2001:db8:ffff::1 >/dev/null 2>&1; then exit 1; fi

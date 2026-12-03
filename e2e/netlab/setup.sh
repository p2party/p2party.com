#!/usr/bin/env bash
# All links, routes, NAT rules and qdiscs live in the disposable namespaces.
set -euo pipefail
id=${NETLAB_ID:?run through e2e/netlab/run.sh}
[[ $(uname -s) == Linux && $EUID -eq 0 && $id =~ ^p2pl-[a-zA-Z0-9]{4,24}$ ]]
hub=$id-internet
owner=/run/p2party-netlab-$id
roles=(internet a b ra rb)
sides=(a b)
dns=198.19.0.1
https=198.19.0.1
stun=198.19.0.1
hosts='198.19.0.1 p2party.com signaling.p2party.com validator-1.p2party.com validator-2.p2party.com stun.p2party.com'
if [[ ${NETLAB_OPERATOR_VIEW:-0} == 1 ]]; then
  # Distinct destinations make the website, lookup and operator ingress visible
  # to the packet collector, without ever inspecting TLS or STUN payloads.
  roles+=(c rc)
  sides+=(c)
  dns=198.19.0.254
  https='{ 198.19.0.10, 198.19.0.11, 198.19.0.12, 198.19.0.14 }'
  stun=198.19.0.13
  hosts='198.19.0.10 p2party.com
198.19.0.11 validator-1.p2party.com
198.19.0.12 validator-2.p2party.com
198.19.0.13 stun.p2party.com
198.19.0.14 signaling.p2party.com'
fi
in_ns() { ip netns exec "$1" "${@:2}"; }
nat() {
  local side=$1 mode=$2 n
  case $side in a) n=1 ;; b) n=2 ;; c) n=3 ;; *) return 2 ;; esac
  local router=$id-r$side inside=10.71.$n.2 outside=198.18.$n.1
  [[ -f $owner/$router && $(<"$owner/$router") == "$id" ]]
  local outgoing="snat to $outside" incoming="" allow="" remember="" portset=""
  case $mode in
    cone)
      portset="set mapped { type inet_service; flags dynamic,timeout; timeout 3m; size 65535; }"
      remember='iifname "lan" oifname "wan" meta l4proto udp update @mapped { udp sport } accept'
      incoming="iifname \"wan\" ip daddr $outside udp dport @mapped dnat to $inside"
      allow="iifname \"wan\" oifname \"lan\" ip daddr $inside meta l4proto udp accept" ;;
    restricted) ;;
    symmetric) outgoing="masquerade fully-random" ;;
    *) return 2 ;;
  esac
  # The router belongs to this run. Replacing the rules leaves established flows
  # in conntrack when a row changes the NAT during a call.
  in_ns "$router" nft -f - <<RULES
flush ruleset
table ip lab {
  $portset
  chain pre { type nat hook prerouting priority dstnat; policy accept;
    $incoming
  }
  chain post { type nat hook postrouting priority srcnat; policy accept;
    oifname "wan" ip saddr $inside $outgoing
  }
  chain input { type filter hook input priority filter; policy accept;
    iifname "wan" meta l4proto udp drop
  }
  chain forward { type filter hook forward priority filter; policy drop;
    $remember
    iifname "lan" oifname "wan" accept
    ct state established,related accept
    $allow
  }
}
RULES
}
if [[ ${1:-} == change ]]; then nat "$2" "$3"; exit; fi
if [[ ${1:-} == down ]]; then
  for role in "${roles[@]}"; do
    ns=$id-$role
    if [[ -f $owner/$ns ]] && [[ $(<"$owner/$ns") == "$id" ]]; then
      ip netns delete "$ns"
      rm -f -- "/etc/netns/$ns/hosts" "/etc/netns/$ns/resolv.conf" "$owner/$ns"
      rmdir -- "/etc/netns/$ns"
    fi
  done
  if [[ -d $owner ]]; then rmdir -- "$owner"; fi
  exit
fi
[[ $# == 4 && $1 =~ ^(cone|restricted|symmetric)$ && $2 =~ ^(cone|restricted|symmetric)$ ]]
[[ $3 =~ ^[0-9]{1,6}$ && $4 =~ ^[0-9]{1,3}$ && $3 -gt 0 && $4 -gt 0 ]]
rate=$3
half=$(( $4 / 2 ))
mkdir -m 700 -- "$owner"
for role in "${roles[@]}"; do
  ns=$id-$role
  [[ ! -e /run/netns/$ns && ! -e /etc/netns/$ns ]]
  ip netns add "$ns"
  mkdir -p "/etc/netns/$ns"
  printf '%s\n' "$id" > "$owner/$ns"
  cat > "/etc/netns/$ns/hosts" <<HOSTS
127.0.0.1 localhost
::1 localhost ip6-localhost
$hosts
HOSTS
  printf 'nameserver %s\noptions attempts:1 timeout:1\n' "$dns" > "/etc/netns/$ns/resolv.conf"
  ip -n "$ns" link set dev lo up
done
ip -n "$hub" addr add 198.19.0.1/32 dev lo
ip -n "$hub" addr add 198.19.0.2/32 dev lo
if [[ ${NETLAB_OPERATOR_VIEW:-0} == 1 ]]; then
  for suffix in 10 11 12 13 14 254; do ip -n "$hub" addr add "198.19.0.$suffix/32" dev lo; done
fi
in_ns "$hub" sysctl -qw net.ipv4.ip_forward=1
for side in "${sides[@]}"; do
  case $side in a) n=1; mode=$1 ;; b) n=2; mode=$2 ;; c) n=3; mode=$2 ;; esac
  peer=$id-$side router=$id-r$side
  ip link add eth0 netns "$peer" type veth peer name lan netns "$router"
  ip link add wan netns "$router" type veth peer name "$side" netns "$hub"
  ip -n "$peer" addr add "10.71.$n.2/24" dev eth0
  ip -n "$router" addr add "10.71.$n.1/24" dev lan
  ip -n "$router" addr add "198.18.$n.1/30" dev wan
  ip -n "$hub" addr add "198.18.$n.2/30" dev "$side"
  ip -n "$peer" link set dev eth0 up
  ip -n "$router" link set dev lan up
  ip -n "$router" link set dev wan up
  ip -n "$hub" link set dev "$side" up
  ip -n "$peer" route add default via "10.71.$n.1"
  ip -n "$router" route add default via "198.18.$n.2"
  in_ns "$router" sysctl -qw net.ipv4.ip_forward=1
  nat "$side" "$mode"
  # Each origin adds half an RTT on send. Cap downloads as well as uploads.
  in_ns "$peer" tc qdisc add dev eth0 root netem delay "${half}ms" rate "${rate}kbit"
  in_ns "$router" tc qdisc add dev lan root netem rate "${rate}kbit"
  in_ns "$hub" tc qdisc add dev "$side" root handle 1: prio bands 3 priomap 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1
  in_ns "$hub" tc qdisc add dev "$side" parent 1:1 handle 10: netem delay "${half}ms"
  in_ns "$hub" tc filter add dev "$side" parent 1: protocol ip prio 1 u32 match ip src 198.19.0.0/24 flowid 1:1
done
if [[ ${NETLAB_IPV6:-0} == 1 ]]; then
  # RFC 5180's benchmarking prefix has global-unicast scope on this isolated link.
  ip -n "$id-a" -6 addr add 2001:2:0:1::2/64 dev eth0 nodad
  ip -n "$id-ra" -6 addr add 2001:2:0:1::1/64 dev lan nodad
  ip -n "$id-ra" -6 addr add 2001:2:0:2::1/64 dev wan nodad
  ip -n "$hub" -6 addr add 2001:2:0:2::2/64 dev a nodad
  in_ns "$id-ra" sysctl -qw net.ipv6.conf.all.forwarding=1
  ip -n "$id-a" -6 route add default via 2001:2:0:1::1
  ip -n "$hub" -6 route add 2001:2:0:1::/64 via 2001:2:0:2::1
  in_ns "$id-a" ping -6 -q -c 2 -W 2 2001:2:0:2::2 >/dev/null
  if ip -n "$id-b" -6 route get 2001:2:0:2::2 >/dev/null 2>&1; then
    echo "The IPv4-only peer unexpectedly has an IPv6 route" >&2
    exit 1
  fi
fi
# The shipping URLs keep their original names and ports inside the lab. Only
# the unprivileged HTTPS, STUN and DNS services listen, entirely inside the hub.
in_ns "$hub" nft -f - <<RULES
table ip services {
  chain pre { type nat hook prerouting priority dstnat; policy accept;
    ip daddr $https tcp dport 443 dnat to 198.19.0.1:58443
    ip daddr $stun udp dport 3478 dnat to 198.19.0.1:58478
    ip daddr $dns udp dport 53 dnat to 198.19.0.1:58453
    ip daddr $dns tcp dport 53 dnat to 198.19.0.1:58453
  }
  chain out { type nat hook output priority dstnat; policy accept;
    ip daddr $dns udp dport 53 dnat to 198.19.0.1:58453
    ip daddr $dns tcp dport 53 dnat to 198.19.0.1:58453
  }
}
RULES
# A public address must have no next hop in the hub. This also covers browser
# traffic that bypasses Chromium's or Firefox's HTTP proxy and DNS settings.
if ip -n "$hub" route get 192.0.2.1 >/dev/null 2>&1; then
  echo "The lab has an unexpected route outside the namespaces" >&2
  exit 1
fi

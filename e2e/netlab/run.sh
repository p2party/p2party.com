#!/usr/bin/env bash
# Run as the ordinary Linux CI user. Only namespace setup/entry needs sudo.
set -euo pipefail
site=$(cd "$(dirname "$0")/../.." && pwd)
cd "$site"
lab=$site/e2e/netlab
[[ $(uname -s) == Linux && $EUID -ne 0 ]]
if [[ ${1:-} == operator-view ]]; then
  shift
  exec bash "$lab/operator/run.sh" "$@"
fi
export NETLAB_SERVER=${NETLAB_SERVER:?Set the path to the checked p2party-server source}
export NETLAB_BUILD=${NETLAB_BUILD:?Set the path to its release-built store and gateway}
[[ -f $NETLAB_BUILD/gateway.mjs && -f $NETLAB_BUILD/store.mjs && -f $site/dist/index.html ]]
if [[ ! -v NETLAB_RESULTS ]]; then NETLAB_RESULTS=$(mktemp /tmp/p2party-netlab-results.XXXXXXXX); fi
export NETLAB_RESULTS
[[ $NETLAB_RESULTS == /* ]]
touch "$NETLAB_RESULTS"
if [[ $# == 0 || $# -gt 1 ]]; then
  if [[ $# == 0 ]]; then
    available=$(node "$lab/matrix.mjs" --list)
    [[ -n $available ]]
    mapfile -t selection <<< "$available"
  else
    selection=("$@")
  fi
  failed=0
  for row in "${selection[@]}"; do if ! bash "$0" "$row"; then failed=1; fi; done
  echo "Network lab results in $NETLAB_RESULTS"
  exit "$failed"
fi

row=$1
NETLAB_MODE=matrix
if [[ $row == loopback ]]; then
  a=cone b=cone kbit=50000 rtt=20 ipv6=0 NETLAB_MODE=loopback
else
  settings=$(node "$lab/matrix.mjs" --settings "$row")
  read -r a b kbit rtt ipv6 <<< "$settings"
fi
work=$(mktemp -d /tmp/p2party-nl.XXXXXXXX)
NETLAB_ID=p2pl-${work##*.}
export NETLAB_ID NETLAB_WORK=$work NETLAB_MODE
as_user=$(id -un)
browser_env=()
if [[ -n ${PLAYWRIGHT_BROWSERS_PATH:-} ]]; then
  browser_env=("PLAYWRIGHT_BROWSERS_PATH=$PLAYWRIGHT_BROWSERS_PATH")
fi
inside() {
  local role=$1
  shift
  sudo -n ip netns exec "$NETLAB_ID-$role" runuser -u "$as_user" -- env \
    PATH="$PATH" NETLAB_ID="$NETLAB_ID" NETLAB_WORK="$work" NETLAB_MODE="$NETLAB_MODE" \
    NETLAB_SERVER="$NETLAB_SERVER" NETLAB_BUILD="$NETLAB_BUILD" NETLAB_RESULTS="$NETLAB_RESULTS" \
    NETLAB_BROWSER="${NETLAB_BROWSER:-chromium}" "${browser_env[@]}" "$@"
}
cleanup() {
  trap - EXIT INT TERM
  for role in a b internet ra rb; do
    local ns=$NETLAB_ID-$role
    if sudo -n test -f "/run/p2party-netlab-$NETLAB_ID/$ns"; then
      local pids
      pids=$(sudo -n ip netns pids "$ns")
      if [[ -n $pids ]]; then xargs -r sudo -n kill -TERM <<< "$pids" 2>/dev/null || true; fi
    fi
  done
  wait 2>/dev/null || true
  sudo -n env NETLAB_ID="$NETLAB_ID" bash "$lab/setup.sh" down
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
sudo -n env NETLAB_ID="$NETLAB_ID" NETLAB_IPV6="$ipv6" bash "$lab/setup.sh" "$a" "$b" "$kbit" "$rtt"
inside internet python3 "$lab/nat-check.py" hub > "$work/reflector.log" &
for _ in {1..50}; do [[ -s $work/reflector.log ]] && break; sleep .1; done
inside a python3 "$lab/nat-check.py" a "$a" --kbit "$kbit" --rtt "$rtt" --output "$work/calibration-a.json"
inside b python3 "$lab/nat-check.py" b "$b" --kbit "$kbit" --rtt "$rtt" --output "$work/calibration-b.json"
stack_role=internet
if [[ $NETLAB_MODE == loopback ]]; then stack_role=a; fi
inside "$stack_role" bash "$lab/stack.sh" > "$work/stack.log" 2>&1 &
stack_pid=$!
for _ in {1..600}; do
  [[ -f $work/ready ]] && break
  if ! kill -0 "$stack_pid" 2>/dev/null; then break; fi
  sleep .1
done
if [[ ! -f $work/ready ]]; then
  for f in stack migrate signaling front gateway dns; do [[ ! -f $work/$f.log ]] || tail -8 "$work/$f.log"; done
  exit 1
fi
if [[ $NETLAB_MODE == loopback ]]; then
  inside "$stack_role" env APP_URL=http://127.0.0.1:58480 SIGNALING_URL=ws://127.0.0.1:58481/ws \
    BLIND_HOSTED_LOOPBACK_PORT=58443 BLIND_HOSTED_LOOPBACK_STUN_PORT=58478 VOLUNTEER_TEST_LOOPBACK=1 bash "$lab/loopback.sh"
  exit
fi
for peer in a b; do
  inside "$peer" node "$lab/peer.mjs" "$peer" "${NETLAB_BROWSER:-chromium}" > "$work/$peer.log" 2>&1 &
done
for _ in {1..350}; do [[ -S $work/a.sock && -S $work/b.sock ]] && break; sleep .1; done
if [[ ! -S $work/a.sock || ! -S $work/b.sock ]]; then tail -8 "$work/a.log" "$work/b.log"; exit 1; fi
inside internet node "$lab/matrix.mjs" --run "$row"

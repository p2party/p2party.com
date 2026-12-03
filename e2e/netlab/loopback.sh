#!/usr/bin/env bash
set -euo pipefail
[[ ${NETLAB_MODE:?} == loopback && $(ip netns identify) == "$NETLAB_ID-a" ]]
failed=0
for script in named-room rolling-private-group blind-private-group volunteer-introduction; do
  if node "e2e/$script.mjs"; then echo "$script passed"; else echo "$script failed"; failed=1; fi
done
exit "$failed"

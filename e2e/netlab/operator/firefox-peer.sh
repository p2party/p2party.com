#!/usr/bin/env bash
# Runs within an Xvfb instance in this browser's own network namespace.
set -euo pipefail
root=$1; side=$2
if [[ $side == b ]]; then
 (
   for _ in {1..1200}; do
     if [[ -f $NETLAB_WORK/request-native-mic ]]; then
       sleep 1.4
       python3 "$root/firefox-key.py"
       exit
     fi
     sleep .1
   done
 ) &
fi
exec node "$root/../peer.mjs" "$side" firefox

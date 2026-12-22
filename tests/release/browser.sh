#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d /tmp/artisong-browser.XXXXXXXX)
cleanup(){
 if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
 rm -rf -- "$work"
}
trap cleanup EXIT
for mode in 1 0; do
 export TEST_REALTIME="$mode"
 echo "Browser TEST_REALTIME=$mode"
 node tests/v16-browser.mjs >"$work/log" 2>&1 &
 pid=$!
 for i in {1..200}; do
  if grep -q '^Ready' "$work/log"; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log"; exit 1; fi
  sleep .1
 done
 grep -q '^Ready' "$work/log" || exit 1
 python3 tests/v16-browser.py
 if [[ "$mode" == 1 ]]; then python3 tests/v19-browser.py; python3 tests/release/idle.py; fi
 kill "$pid";wait "$pid";unset pid
done

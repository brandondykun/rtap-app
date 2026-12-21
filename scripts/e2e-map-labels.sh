#!/bin/bash
# Release checks: Live locations → Labels hide zoomed out. Runs flow 105 (which takes three screenshots of test user
# 2's marker at zoom 14.5, 12.5 and 14.5 again), then reads them with the Mac's text recognition: user 2's callsign
# must show in the first and third and not in the second. Maestro can't see the map's labels itself (Mapbox draws them
# outside the accessibility tree). Same environment as scripts/e2e.sh (OTA=1 for the preview build).
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/e2e.sh .maestro/flows/105-labels-hide-zoomed-out.yaml
# The run's screenshots, in the newest run folder scripts/e2e.sh made.
shots=$(dirname "$(find "$(ls -td build/maestro/2*/ | head -1)" -name 1-zoomed-in.png | head -1)")

callsign=$(grep -E '^TEST_ANDROID_2_CALLSIGN=' .maestro/.env.local | head -1 | cut -d= -f2- | tr -d '"')
[ -n "$callsign" ] || { echo "TEST_ANDROID_2_CALLSIGN is not set in .maestro/.env.local" >&2; exit 1; }

# Upper case and without spaces on both sides: the map draws callsigns in capitals, and recognition sometimes splits
# or joins words.
squash() { tr '[:lower:]' '[:upper:]' | tr -d ' \n'; }
want=$(printf '%s' "$callsign" | squash)
shows() { swift scripts/ocr-text.swift "$shots/$1.png" | squash | grep -qF "$want"; }

fail=0
check() { # name, expected (shown / hidden)
  if shows "$1"; then got=shown; else got=hidden; fi
  if [ "$got" = "$2" ]; then echo "ok: $1: callsign $got"; else echo "FAILED: $1: callsign $got, expected $2" >&2; fail=1; fi
}
check 1-zoomed-in shown
check 2-zoomed-out hidden
check 3-zoomed-in-again shown
exit $fail

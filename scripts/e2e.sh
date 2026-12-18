#!/usr/bin/env bash
# Run the Maestro flows against the build already installed on a plugged-in Android device.
#   scripts/e2e.sh                 all flows
#   scripts/e2e.sh .maestro/flows/01-welcome-and-sign-in.yaml
#   OTA=1 scripts/e2e.sh …        on the channel's over-the-air update instead of the build's own code
# APP_ID defaults to the preview build. Flows clear that app's data, so use test accounts only.
set -euo pipefail
cd "$(dirname "$0")/.."
APP_ID="${APP_ID:-com.eratas.rtap.preview}"

# Test accounts from .maestro/.env.local (git-ignored): TEST_ANDROID_<n>_EMAIL / _PASSWORD / _CALLSIGN reach the flows
# as USER<n>_EMAIL / USER<n>_PASSWORD / USER<n>_CALLSIGN (user 1 is the main account, 2 the second person, and so on).
# Read line by line (not sourced), so a password with symbols or spaces stays exactly as typed.
accounts=()
api_url="https://staging-api.rtap.app"
env_file=".maestro/.env.local"
if [ -f "$env_file" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in '' | '#'*) continue ;; esac
    key="${line%%=*}"
    value="${line#*=}"
    # One pair of surrounding quotes is optional: "Test Android 1" and Test Android 1 are the same.
    if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then value="${BASH_REMATCH[1]}"; fi
    if [[ "$key" =~ ^TEST_ANDROID_([0-9]+)_(EMAIL|PASSWORD|CALLSIGN)$ ]] && [ -n "$value" ]; then
      accounts+=(-e "USER${BASH_REMATCH[1]}_${BASH_REMATCH[2]}=$value")
    elif [ "$key" = API_URL ] && [ -n "$value" ]; then
      api_url="$value"
    fi
  done <"$env_file"
fi

# Flows reset the test accounts and act as the second person through this API (.maestro/scripts/api.js).
# Never production: the test-setup endpoints exist on staging only, and the flows wipe the test accounts' data.
if [[ "$api_url" =~ ://api\.rtap\.app ]]; then
  echo "API_URL points at production ($api_url). The Maestro flows run against staging only." >&2
  exit 1
fi

if ! adb get-state >/dev/null 2>&1; then
  echo "No Android device found. Plug it in, unlock it and allow USB debugging, then run this again." >&2
  exit 1
fi
if ! adb shell pm path "$APP_ID" >/dev/null 2>&1; then
  echo "$APP_ID isn't installed on the device. Install the preview build first." >&2
  exit 1
fi

# Maestro's own install of its two helper apps hangs on the Pixel (it waits on the device forever), while a plain
# `adb install` of the same files works. So install them here, from this Maestro version, whenever they're missing
# or Maestro has changed, and tell Maestro not to reinstall them.
# Run output (reports, screenshots of the real location) stays out of git through a .gitignore inside the folder:
# a line in the root .gitignore would change the native fingerprint, so preview builds would stop taking updates.
mkdir -p build/maestro && echo '*' > build/maestro/.gitignore

version="$(maestro --version 2>/dev/null | tail -1)"
stamp="build/maestro/driver-$(adb get-serialno)"
if [ "$(cat "$stamp" 2>/dev/null)" != "$version" ] || ! adb shell pm path dev.mobile.maestro >/dev/null 2>&1 \
  || ! adb shell pm path dev.mobile.maestro.test >/dev/null 2>&1; then
  echo "Installing Maestro $version's helper apps on the device..."
  jar="$(dirname "$(readlink -f "$(command -v maestro)")")/../lib/maestro-client.jar"
  apks="$(mktemp -d)"
  unzip -q -o "$jar" maestro-app.apk maestro-server.apk -d "$apks"
  adb install -r -t "$apks/maestro-app.apk" >/dev/null
  adb install -r -t "$apks/maestro-server.apk" >/dev/null
  rm -rf "$apks"
  echo "$version" > "$stamp"
fi

# Animations off for steadier runs; turned back on when the run ends.
scales() { for s in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global "$s" "$1"; done; }
# Offline tests turn airplane mode on; whatever happens, the run ends with it off and animations back on.
online() { adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || true; }
online
scales 0
trap 'scales 1; online' EXIT

out="build/maestro/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"
# OTA=1: each flow restarts the app onto the channel's over-the-air update (subflows/take-update.yaml).
[ -n "${OTA:-}" ] && accounts+=(-e OTA=1)
maestro test --no-reinstall-driver -e APP_ID="$APP_ID" -e API_URL="$api_url" ${accounts[@]+"${accounts[@]}"} --format junit --output "$out/report.xml" --test-output-dir "$out" "${1:-.maestro}"
echo "Report and failure screenshots: $out"

#!/usr/bin/env bash
# Run the Maestro flows against the build already installed on a plugged-in Android device, or on the booted iOS
# Simulator with PLATFORM=ios.
#   scripts/e2e.sh                 all flows
#   scripts/e2e.sh .maestro/flows/01-welcome-and-sign-in.yaml
#   OTA=1 scripts/e2e.sh …        on the channel's over-the-air update instead of the build's own code
#   PLATFORM=ios scripts/e2e.sh …  on the booted iOS Simulator (the preview-simulator build); flows tagged
#                                  android-only (airplane mode, Android's back button, pull to refresh) are skipped
#   QUICK=1 scripts/e2e.sh …      only the flows tagged ios-quick (routine iOS runs; releases need the full suite)
# A flow that fails is run once more at the end; passing then, it's reported as flaky (build/maestro/flaky.log).
# APP_ID defaults to the preview build. Flows clear that app's data, so use test accounts only.
set -euo pipefail
cd "$(dirname "$0")/.."
APP_ID="${APP_ID:-com.eratas.rtap.preview}"
PLATFORM="${PLATFORM:-android}"
case "$PLATFORM" in android | ios) ;; *) echo "PLATFORM is android or ios, not $PLATFORM." >&2; exit 1 ;; esac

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

# Taps that wait for their result go through the retry subflows (the iOS Simulator drops taps; scripts/check-taps.mjs).
node scripts/check-taps.mjs || exit 1

# A full iOS run writes about 3.5 GB before the passed flows' device logs are pruned (below); a full disk fails flows
# part way through.
free_gb=$(df -g . | awk 'NR==2 {print $4}')
if [ "$free_gb" -lt 8 ]; then
  echo "Only ${free_gb} GB free on this disk; a run needs about 8 GB. Free some space (old build/maestro runs), then run this again." >&2
  exit 1
fi

# Run output (reports, screenshots of the real location) stays out of git through a .gitignore inside the folder:
# a line in the root .gitignore would change the native fingerprint, so preview builds would stop taking updates.
mkdir -p build/maestro && echo '*' > build/maestro/.gitignore

target=()
if [ "$PLATFORM" = ios ]; then
  # The booted Simulator (one at a time: Maestro would pick one of several at random).
  sims=$(xcrun simctl list devices booted -j | node -pe 'Object.values(JSON.parse(require("fs").readFileSync(0)).devices).flat().map(d => d.udid).join("\n")')
  if [ -z "$sims" ]; then
    echo "No iOS Simulator is booted. Open one (open -a Simulator), then run this again." >&2
    exit 1
  fi
  if [ "$(printf '%s\n' "$sims" | wc -l | tr -d ' ')" -gt 1 ]; then
    echo "More than one iOS Simulator is booted. Shut the others down (xcrun simctl shutdown <id>) and run this again." >&2
    exit 1
  fi
  if ! xcrun simctl get_app_container "$sims" "$APP_ID" >/dev/null 2>&1; then
    echo "$APP_ID isn't installed on the Simulator. Install the preview-simulator build first:" >&2
    echo "  npx eas-cli@latest build:run -p ios --profile preview-simulator --latest" >&2
    exit 1
  fi
  # A fixed position (Sydney): the Simulator has none of its own, and the flows share the device's location.
  xcrun simctl location "$sims" set -33.8688,151.2093
  # Location allowed: Maestro's "all: allow" doesn't turn it back on after a flow denied it (flow 100 does).
  xcrun simctl privacy "$sims" grant location-always "$APP_ID"
  target=(--device "$sims" --exclude-tags android-only)
else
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

  # A fixed position (Sydney), as on the Simulator. Indoors the device's own GPS can drop out for minutes ("Waiting
  # for GPS…"), and the flows that share the device's location then fail. For the run, test providers stand in for
  # GPS, network and fused location, fed the same point every 2 seconds (a watching app only hears a new fix when one
  # is sent). When the run ends they're removed, and the device goes back to its own location.
  providers=(gps network fused)
  real_location() {
    [ -n "${feeder:-}" ] && kill "$feeder" 2>/dev/null
    for p in "${providers[@]}"; do adb shell cmd location providers remove-test-provider "$p" >/dev/null 2>&1 || true; done
    adb shell appops set com.android.shell android:mock_location default >/dev/null 2>&1 || true
  }
  real_location
  adb shell appops set com.android.shell android:mock_location allow
  for p in "${providers[@]}"; do
    adb shell cmd location providers add-test-provider "$p" --supportsAltitude --supportsSpeed --supportsBearing
    adb shell cmd location providers set-test-provider-enabled "$p" true
  done
  run_pid=$$
  (
    while kill -0 "$run_pid" 2>/dev/null; do
      for p in "${providers[@]}"; do
        adb shell cmd location providers set-test-provider-location "$p" --location -33.8688,151.2093 --accuracy 5 >/dev/null 2>&1 || true
      done
      sleep 2
    done
  ) &
  feeder=$!
  disown "$feeder"
  trap 'real_location; scales 1; online' EXIT
  target=(--no-reinstall-driver)
fi

out="build/maestro/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"
# OTA=1: each flow restarts the app onto the channel's over-the-air update (subflows/take-update.yaml).
[ -n "${OTA:-}" ] && accounts+=(-e OTA=1)
[ -n "${QUICK:-}" ] && target+=(--include-tags ios-quick)
rc=0
maestro test ${target[@]+"${target[@]}"} -e APP_ID="$APP_ID" -e API_URL="$api_url" ${accounts[@]+"${accounts[@]}"} --format junit --output "$out/report.xml" --test-output-dir "$out" "${1:-.maestro}" | tee "$out/maestro.txt" || rc=$?

# A flow that fails runs once more, on its own. A timing hiccup (a tap the Simulator dropped, a slow sync) fails a
# flow now and then, and it passes the second time: that counts as a pass, but it's listed as flaky, here and in
# build/maestro/flaky.log, to be fixed later. A flow that fails twice fails the run. Only when Maestro finished the
# run (its "N/M Flows" line): if it stopped part way, some flows never ran, and passing retries mustn't hide that.
if [ "$rc" -ne 0 ] && grep -qE '^[0-9]+/[0-9]+ Flows? (Failed|Passed)' "$out/maestro.txt"; then
  failed="$(node -e '
    const xml = require("fs").readFileSync(process.argv[1], "utf8");
    for (const [tag] of xml.matchAll(/<testcase\b[^>]*>/g)) {
      const status = tag.match(/\bstatus="([^"]*)"/)?.[1];
      const file = tag.match(/\bfile="([^"]*)"/)?.[1];
      if (file && status && status !== "SUCCESS") console.log(file);
    }' "$out/report.xml")"
  if [ -n "$failed" ]; then
    rc=0
    flaky=()
    while IFS= read -r flow; do
      echo "Retrying $flow..."
      retry="$out/retry-$(basename "$flow" .yaml)"
      if maestro test ${target[@]+"${target[@]}"} -e APP_ID="$APP_ID" -e API_URL="$api_url" ${accounts[@]+"${accounts[@]}"} --format junit --output "$retry.xml" --test-output-dir "$retry" "$flow" </dev/null; then
        flaky+=("$flow")
      else
        rc=1
        echo "Failed again: $flow"
      fi
    done <<<"$failed"
    for flow in ${flaky[@]+"${flaky[@]}"}; do
      echo "Flaky (failed, then passed on retry): $flow"
      echo "$(date '+%Y-%m-%d %H:%M') $PLATFORM $flow $out" >>build/maestro/flaky.log
    done
  fi
fi
# Passed flows keep their steps and screenshots but not their device logs (up to 200 MB a flow on iOS); failed ones
# keep everything.
find "$out" -name commands.json -print0 | while IFS= read -r -d '' commands; do
  grep -q '"status" *: *"FAILED"' "$commands" || rm -rf "$(dirname "$commands")/logs"
done
echo "Report and failure screenshots: $out"
exit "$rc"

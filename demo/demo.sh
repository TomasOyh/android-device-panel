#!/bin/bash
# Nexus with a virtual Android phone beside the agent. No cable, no sign-in.
#   ./demo.sh         opens it and leaves it to you
#   ./demo.sh film    plays the demo by itself
#   ./demo.sh rehearse  the agent's part, with a scripted agent
#   ./demo.sh real    the same phone in Nexus with your own sign-in and a real agent (open the folder demo/shop there)
set -euo pipefail
cd "$(dirname "$0")"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
ADB="$ANDROID_HOME/platform-tools/adb"
ready() { [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; }
# One that is closing from the last time still answers for a moment.
while pgrep -f 'qemu-system.*-read-only' >/dev/null && ! ready; do sleep 1; done
if ! ready; then
  AVD="$("$ANDROID_HOME/emulator/emulator" -list-avds | head -1)"
  echo "Starting the virtual phone ($AVD). Nothing done on it is kept."
  "$ANDROID_HOME/emulator/emulator" -avd "$AVD" -read-only -no-window -no-audio -no-boot-anim -no-snapshot-save >emulator.log 2>&1 &
  PHONE=$!
  trap 'kill $PHONE 2>/dev/null || true; wait $PHONE 2>/dev/null || true' EXIT
  until ready; do
    kill -0 $PHONE 2>/dev/null || { echo "The virtual phone did not start. See demo/emulator.log"; exit 1; }
    sleep 1
  done
fi
bash shop/run.sh
if [ "${1:-}" = real ]; then
  cd ../nexus/apps/desktop-next
  npm run try
  exit
fi
../nexus/apps/desktop-next/node_modules/.bin/tsx demo.mts "${1:-open}"

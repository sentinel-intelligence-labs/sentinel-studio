#!/bin/sh
# Double-click in Finder to start Sentinel Studio. The package is not signed by Apple, so macOS blocks it
# the first time: allow it in System Settings > Privacy & Security > Open Anyway.
cd "$(dirname "$0")" || exit 1
if [ ! -x runtime/node ]; then
  echo "Unpack the whole package first, then open this file again."
  read -r _
  exit 1
fi
# Files downloaded from the internet are quarantined; the runtime and downloaded models must be allowed to run.
xattr -dr com.apple.quarantine . 2>/dev/null
export STUDIO_RESTARTABLE=1
# An update may bring a new Node.js runtime, which replaces the old one while Studio is stopped.
new_runtime() {
  if [ -f runtime/node.new ]; then mv -f runtime/node.new runtime/node && chmod +x runtime/node && xattr -d com.apple.quarantine runtime/node 2>/dev/null; fi
}
new_runtime
# Studio runs without this Terminal window, which closes once Studio is open. If it does not start, it runs here,
# so the error can be read.
if [ "$STUDIO_BACKGROUND" != 1 ] && [ "$STUDIO_NO_OPEN" != 1 ] && ./runtime/node backend/start-hidden.cjs open; then exit 0; fi
while :; do
  new_runtime
  ./runtime/node backend/launcher.cjs
  code=$?
  [ "$code" -eq 75 ] && continue
  [ "$code" -eq 0 ] || read -r _
  exit "$code"
done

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
while :; do
  # An update may bring a new Node.js runtime, which replaces the old one while Studio is stopped.
  if [ -f runtime/node.new ]; then mv -f runtime/node.new runtime/node && chmod +x runtime/node && xattr -d com.apple.quarantine runtime/node 2>/dev/null; fi
  ./runtime/node backend/launcher.cjs
  code=$?
  [ "$code" -eq 75 ] && continue
  [ "$code" -eq 0 ] || read -r _
  exit "$code"
done

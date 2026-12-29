#!/bin/sh
# Starts Sentinel Studio with the Node.js runtime in this package and opens it.
cd "$(dirname "$0")" || exit 1
if [ ! -x runtime/node ]; then
  echo "Unpack the whole package first, then run this script again."
  exit 1
fi
export STUDIO_RESTARTABLE=1
# An update may bring a new Node.js runtime, which replaces the old one while Studio is stopped.
new_runtime() {
  if [ -f runtime/node.new ]; then mv -f runtime/node.new runtime/node && chmod +x runtime/node; fi
}
new_runtime
# Studio runs without this terminal. It stays here on a computer without a screen, such as a server, and when Studio
# does not start, so the error can be read.
if [ "$STUDIO_BACKGROUND" != 1 ] && [ "$STUDIO_NO_OPEN" != 1 ] && [ -n "$DISPLAY$WAYLAND_DISPLAY" ] && ./runtime/node backend/start-hidden.cjs open; then exit 0; fi
while :; do
  new_runtime
  ./runtime/node backend/launcher.cjs
  code=$?
  [ "$code" -eq 75 ] || exit "$code"
done

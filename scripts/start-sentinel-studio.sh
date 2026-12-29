#!/bin/sh
# Starts Sentinel Studio with the Node.js runtime in this package and opens it.
cd "$(dirname "$0")" || exit 1
# A terminal that was opened only for this script, by the applications menu or a double-click, closes when it ends. There
# the script leads its own session, and waits so an error can be read. Typed in a terminal, it ends as usual.
wait_to_read() {
  session=
  [ -t 0 ] && read -r _ _ _ _ _ session _ 2>/dev/null < "/proc/$$/stat"
  if [ "$session" = "$$" ]; then echo "Press Enter to close this window."; read -r _; fi
}
if [ ! -x runtime/node ]; then
  echo "Unpack the whole package first, then run this script again."
  wait_to_read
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
  [ "$code" -eq 75 ] && continue
  [ "$code" -eq 0 ] || wait_to_read
  exit "$code"
done

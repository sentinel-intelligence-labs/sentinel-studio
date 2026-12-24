#!/bin/sh
# Starts Sentinel Studio with the Node.js runtime in this package and opens it in the browser.
cd "$(dirname "$0")" || exit 1
if [ ! -x runtime/node ]; then
  echo "Unpack the whole package first, then run this script again."
  exit 1
fi
export STUDIO_RESTARTABLE=1
while :; do
  # An update may bring a new Node.js runtime, which replaces the old one while Studio is stopped.
  if [ -f runtime/node.new ]; then mv -f runtime/node.new runtime/node && chmod +x runtime/node; fi
  ./runtime/node backend/launcher.cjs
  code=$?
  [ "$code" -eq 75 ] || exit "$code"
done

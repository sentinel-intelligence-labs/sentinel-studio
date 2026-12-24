#!/bin/sh
# Starts Sentinel Studio with the Node.js runtime in this package and opens it in the browser.
cd "$(dirname "$0")" || exit 1
if [ ! -x runtime/node ]; then
  echo "Unpack the whole package first, then run this script again."
  exit 1
fi
exec ./runtime/node backend/launcher.cjs

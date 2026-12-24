#!/bin/sh
# Double-click in Finder to start Sentinel Studio. The first time, right-click it and choose Open: the package is
# not signed, so macOS asks before it runs.
cd "$(dirname "$0")" || exit 1
if [ ! -x runtime/node ]; then
  echo "Unpack the whole package first, then open this file again."
  read -r _
  exit 1
fi
# Files downloaded from the internet are quarantined; the runtime and downloaded models must be allowed to run.
xattr -dr com.apple.quarantine . 2>/dev/null
./runtime/node backend/launcher.cjs || read -r _

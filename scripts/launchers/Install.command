#!/bin/sh
# macOS and Linux. Run the bundled helper without requiring a package manager.
cd "$(dirname "$0")" || exit 1
if node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)' 2>/dev/null; then
  node ./cli.mjs install
  result=$?
else
  echo 'Install Node.js 24 or newer from https://nodejs.org/en/download, then open this file again.'
  result=1
fi
if [ -t 0 ]; then
  printf '\nPress Return to close this window when you are done. '
  read -r answer
fi
exit "$result"

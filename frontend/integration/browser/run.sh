#!/bin/sh
set -eu
if [ -n "${NODE_OPTIONS-}" ] || [ -n "${NODE_PATH-}" ]; then
  echo 'Node preloads/search paths are forbidden for the isolated browser runner.' >&2
  exit 1
fi
exec node integration/browser/runner.cjs "$@"

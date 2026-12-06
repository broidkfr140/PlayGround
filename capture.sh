#!/usr/bin/env bash
# Capture desktop and mobile views of an already-running deployment.
# Screenshots are written outside the source tree; the app is never restarted here.
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
: "${CAPTURE_URL:?CAPTURE_URL must be set}"
: "${CAPTURE_DIR:?CAPTURE_DIR must be set}"

/usr/bin/time -p mkdir -p "$CAPTURE_DIR"
capture_dir="$(/usr/bin/time -p bash -c 'cd -- "$1" && pwd -P' _ "$CAPTURE_DIR")"

case "$capture_dir/" in
  "$script_dir/"*)
    echo "CAPTURE_DIR must be outside the project source tree: $capture_dir" >&2
    exit 1
    ;;
esac

export CAPTURE_URL CAPTURE_DIR="$capture_dir"

set +e
/usr/bin/time -p node "$script_dir/scripts/capture.mjs"
status=$?
set -e

# 75 means navigation/browser infrastructure was temporarily unavailable; the
# controller can retry. Everything else is a script or rendering defect.
if (( status == 75 )); then
  exit 75
fi
if (( status != 0 )); then
  exit 1
fi

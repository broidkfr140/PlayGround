#!/usr/bin/env bash
# Serve the static POOLROOMS build in the foreground and publish deployment metadata.
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
cd "$script_dir"

export PORT="${PORT:-3000}"
: "${OPENCODE_WEB_DIR:?OPENCODE_WEB_DIR must be set by the runtime}"
: "${RUNTIME_DIR:?RUNTIME_DIR must be set by the runtime}"

# Worker metadata only: never place build output or captures here.
/usr/bin/time -p mkdir -p "$OPENCODE_WEB_DIR"

# This is a static site, so there is nothing to install. Keep the hooks for a
# future package.json so the same script continues to satisfy the contract.
if [[ -f package.json ]]; then
  if [[ -f package-lock.json ]]; then
    /usr/bin/time -p npm ci --no-audit --no-fund
  else
    /usr/bin/time -p npm install --no-audit --no-fund
  fi
  if /usr/bin/time -p node -e 'const p = require("./package.json"); process.exit(p.scripts && p.scripts.build ? 0 : 1)'; then
    /usr/bin/time -p npm run build
  fi
fi

/usr/bin/time -p node -e '
  const { writeFileSync } = require("node:fs");
  const { resolve } = require("node:path");
  const [file, project, directory] = process.argv.slice(1);
  writeFileSync(file, JSON.stringify({ project: resolve(project), directory: resolve(directory) }));
' "$OPENCODE_WEB_DIR/deployment-output.json" "$script_dir" "$script_dir"

# The runtime server keeps the static directory inside PROJECT_DIR and serves it
# on PORT. It also provides the live-preview reload endpoint used by the editor.
exec /usr/bin/time -p node "$RUNTIME_DIR/scripts/default-start.mjs"

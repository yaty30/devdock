#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "Building and packaging DevDock..."
npm run make

echo
echo "Build complete. Artifacts are in out/make"

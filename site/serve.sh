#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export DOTNET_ROOT="$(dirname "$(readlink -f "$(command -v dotnet)")")"
export PATH="$PATH:$HOME/.dotnet/tools"
exec bash .github/scripts/with-headless-wayland.sh python3 site/serve.py "$@"

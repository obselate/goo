#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
native=artifacts/wasm-native
if [[ ! -f $native/net11.0/goo-harfbuzz.a || ! -f $native/net11.0/goo-harfbuzz-gpu.a ]]; then
    bash .github/scripts/build-text-native-wasm.sh "$native" net11.0
fi
rm -rf artifacts/web/wwwroot/{docs,api,examples,playground}
dotnet publish site -c Release -p:GooWasmNativeRoot="$PWD/$native" -o artifacts/web
dotnet run --project tools/Goo.Site -c Release -- . artifacts/web/wwwroot
dotnet publish site/playground -c Release -p:GooWasmNativeRoot="$PWD/$native" -o artifacts/lab
mkdir -p artifacts/web/wwwroot/playground
cp -a artifacts/lab/wwwroot/. artifacts/web/wwwroot/playground/
npm ci --prefix site/editor --ignore-scripts --no-audit --no-fund
npm run --prefix site/editor build
python3 site/examples.py
if [[ "${1:-}" == --verify ]]; then
    export DOTNET_ROOT="$(dirname "$(readlink -f "$(command -v dotnet)")")"
    export PATH="$PATH:$HOME/.dotnet/tools"
    bash .github/scripts/with-headless-wayland.sh python3 site/verify-examples.py
fi

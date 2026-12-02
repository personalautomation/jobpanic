#!/usr/bin/env bash
# Builds Telegram's TDLib (libtdjson) from its official sources at a pinned commit, and tg-bridge on it.
# Needs: sudo apt-get install -y cmake g++ gperf make zlib1g-dev libssl-dev
# Takes 20-40 min the first time (3-4 GB of memory per compiler process: JOBS=2 by default).
# Result: ~/.local/lib/jobpanic/{tg-bridge,libtdjson.so*}; the companion runs tg-bridge from there.
set -euo pipefail

TD_COMMIT=d18edaa2992e9caf2968d44b5fb8bec52ebd1e66 # TDLib 1.8.71, 2026-12-01. Raise by hand, after reading what changed.
SRC=${TD_SRC:-$HOME/.local/src/td}
OUT=${TG_BRIDGE_DIR:-$HOME/.local/lib/jobpanic}
JOBS=${JOBS:-2}
HERE=$(cd "$(dirname "$0")" && pwd)

[ -d "$SRC/.git" ] || git clone https://github.com/tdlib/td.git "$SRC"
git -C "$SRC" fetch -q origin
git -C "$SRC" checkout -q "$TD_COMMIT"

mkdir -p "$SRC/build" "$OUT"
cd "$SRC/build"
cmake -DCMAKE_BUILD_TYPE=Release .. >/dev/null
cmake --build . --target tdjson -j"$JOBS"

cp -P "$SRC"/build/libtdjson.so* "$OUT"/
# td_json_client.h is in the sources, tdjson_export.h is made by the build.
cc -O2 -Wall -Wextra -o "$OUT/tg-bridge" "$HERE/tg-bridge.c" -I"$SRC" -I"$SRC/build" -L"$OUT" -ltdjson -lpthread -Wl,-rpath,'$ORIGIN'
echo "built: $OUT/tg-bridge (TDLib $TD_COMMIT)"

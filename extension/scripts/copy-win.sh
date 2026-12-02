#!/usr/bin/env bash
# Copies the build to <Windows profile>\Downloads\JobPanic\extension, where Chrome loads it unpacked.
# JOBPANIC_ROOT_DIR (a Linux path, as for the companion) sets another folder.
set -euo pipefail
root="${JOBPANIC_ROOT_DIR:-}"
if [ -z "$root" ]; then
  profile="$(cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r')"
  root="$(wslpath "$profile")/Downloads/JobPanic"
fi
rm -rf "$root/extension"
mkdir -p "$root"
cp -r .output/chrome-mv3 "$root/extension"
echo "Copied to $root/extension"

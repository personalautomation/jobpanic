#!/usr/bin/env bash
# Installs the companion as a systemd user service: starts with WSL, restarts on failure.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
node_bin="$(command -v node)"
start="\"$node_bin\" \"$here/src/server.ts\""
node_dir="$(dirname "$node_bin"):"
# Node from nvm: its default version is looked up on every start, since an upgrade removes the old version's folder
# (a fixed path then fails with 203/EXEC and the service stays down).
nvm_dir="${NVM_DIR:-$HOME/.nvm}"
nvm_sh="$nvm_dir/nvm.sh"
if [[ "$node_bin" == "$nvm_dir/"* && -f "$nvm_sh" ]]; then
  start="/bin/bash -c '. \"$nvm_sh\" --no-use && nvm use default >/dev/null && exec node \"$here/src/server.ts\"'"
  node_dir="" # nvm use puts the default version's folder on PATH
fi
unit="$HOME/.config/systemd/user/jobpanic-companion.service"
mkdir -p "$(dirname "$unit")"
cat > "$unit" <<UNIT
[Unit]
Description=JobPanic companion (Chrome extension backend)

[Service]
WorkingDirectory=$here
ExecStart=$start
Environment="PATH=$HOME/.local/bin:$node_dir/usr/local/bin:/usr/bin:/bin"
Environment="WSL_DISTRO_NAME=${WSL_DISTRO_NAME:-Ubuntu}"
Environment=WSL_INTEROP=/run/WSL/1_interop
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now jobpanic-companion.service
systemctl --user restart jobpanic-companion.service
echo "Installed: $unit"

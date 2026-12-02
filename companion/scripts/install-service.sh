#!/usr/bin/env bash
# Installs the companion as a systemd user service: starts with WSL, restarts on failure.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
node_bin="$(command -v node)"
unit="$HOME/.config/systemd/user/jobpanic-companion.service"
mkdir -p "$(dirname "$unit")"
cat > "$unit" <<UNIT
[Unit]
Description=JobPanic companion (Chrome extension backend)

[Service]
WorkingDirectory=$here
ExecStart="$node_bin" "$here/src/server.ts"
Environment="PATH=$HOME/.local/bin:$(dirname "$node_bin"):/usr/local/bin:/usr/bin:/bin"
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

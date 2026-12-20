#!/usr/bin/env bash
# Builds the phone's app (docs/android.md) into app/build/outputs/apk/release/app-release.apk, served by the companion
# at /app/jobpanic.apk. Once: the key to sign it (~/.config/jobpanic/android.jks: an update must have the same one) and
# local.properties (the SDK, the key, the companion's address from `tailscale status`).
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-$(ls -d ~/opt/jdk-17* | head -1)}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
KEY=~/.config/jobpanic/android.jks
PASS_FILE=~/.config/jobpanic/android.pass
if [ ! -f "$KEY" ]; then
  mkdir -p ~/.config/jobpanic
  head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$PASS_FILE"
  chmod 600 "$PASS_FILE"
  keytool -genkeypair -keystore "$KEY" -alias jobpanic -keyalg RSA -keysize 2048 -validity 36500 \
    -storepass "$(cat "$PASS_FILE")" -keypass "$(cat "$PASS_FILE")" -dname "CN=JobPanic"
fi
if [ ! -f local.properties ]; then
  DNS=$(tailscale status --json 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)['Self']['DNSName'].rstrip('.'))" 2>/dev/null || true)
  {
    echo "sdk.dir=$ANDROID_HOME"
    echo "jobpanic.keystore=$KEY"
    echo "jobpanic.keystorePassword=$(cat "$PASS_FILE")"
    [ -n "$DNS" ] && echo "jobpanic.url=https://$DNS:7878"
  } > local.properties
fi
GRADLE="${GRADLE:-$(ls -d ~/opt/gradle-*/bin/gradle | head -1)}"
"$GRADLE" --no-daemon -q testReleaseUnitTest assembleRelease
ls -la app/build/outputs/apk/release/app-release.apk

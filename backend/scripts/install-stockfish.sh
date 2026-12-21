#!/bin/sh
# Install the pinned Stockfish release (used by the Docker image and CI).
# Changing the release here changes stored engine profiles; keep
# SAMEMOVE_ENGINE_EXPECTED_ID (default in app/config.py) in step.
set -eu

RELEASE=sf_19
case "$(uname -m)" in
  x86_64|amd64)
    ASSET=stockfish-linux-x86-64-universal
    SHA256=9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f ;;
  aarch64|arm64)
    ASSET=stockfish-linux-arm64-universal
    SHA256=fe26cfd1d9db4c8af3d21e24d9ff34cacb31c1f940085a7583da11796f2bac01 ;;
  *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac

TARGET=${1:-/usr/local/bin/stockfish}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
curl -fsSL --retry 3 -o "$WORK/sf.tar.gz" \
  "https://github.com/official-stockfish/Stockfish/releases/download/$RELEASE/$ASSET.tar.gz"
echo "$SHA256  $WORK/sf.tar.gz" | sha256sum -c -
tar -xzf "$WORK/sf.tar.gz" -C "$WORK" "stockfish/$ASSET"
install -m 0755 "$WORK/stockfish/$ASSET" "$TARGET"
printf 'uci\nquit\n' | "$TARGET" | grep -q '^id name Stockfish 19'

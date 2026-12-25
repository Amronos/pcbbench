#!/usr/bin/env bash
# Sets up this Ubuntu 24.04 or newer machine for Sprocket runs. Run it from a clone of the repo:
#   bench/harnesses/sprocket/setup.sh
set -euo pipefail
SPROCKET_VERSION=0.6.2
CLAUDE_CODE_VERSION=2.1.358
HERE=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.local/bin:$HOME/.bun/bin:$PATH"

sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq ca-certificates curl git unzip python3 build-essential tmux \
	libfuse2t64 xvfb xauth libgl1 libegl1 libxkbcommon-x11-0 libnss3 fonts-dejavu-core
command -v node >/dev/null || {
	curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
	sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq nodejs
}

command -v bun >/dev/null || curl -fsSL https://bun.sh/install | bash
(cd "$HERE/../.." && bun install --frozen-lockfile)

sudo npm install -g "usesprocket@$SPROCKET_VERSION"
# Sprocket runs Claude models through the local Claude Code CLI.
curl -fsSL https://claude.ai/install.sh | bash -s "$CLAUDE_CODE_VERSION"
sprocket --version
claude --version

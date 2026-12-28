#!/usr/bin/env bash
# Sets up this Ubuntu 24.04 or newer machine for Claude Code and Codex runs. Run it from a clone of the repo:
#   bench/harnesses/cli/setup.sh
set -euo pipefail
KICAD_VERSION=11.0.0~rc1
CLAUDE_CODE_VERSION=2.1.358
CODEX_VERSION=0.180.0
# Released kicad-python (0.9.3) has no KiCad.get_schematic, which the recorder calls.
KICAD_PYTHON_COMMIT=e696ecce8f5751f95ab1b2a7687cf60046eea592
KIPY="$HOME/.local/share/pcbbench/kipy"
HERE=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.local/bin:$HOME/.bun/bin:$PATH"

sudo add-apt-repository -y ppa:kicad/kicad-11.0-releases
sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq ca-certificates curl git unzip zip python3 python3-pip python3-venv \
	build-essential ripgrep tmux "kicad=$KICAD_VERSION*" "kicad-libraries=$KICAD_VERSION*"
command -v node >/dev/null || {
	curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
	sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq nodejs
}

command -v bun >/dev/null || curl -fsSL https://bun.sh/install | bash
(cd "$HERE/../.." && bun install --frozen-lockfile)

curl -fsSL https://claude.ai/install.sh | bash -s "$CLAUDE_CODE_VERSION"
sudo npm install -g "@openai/codex@$CODEX_VERSION"

# KiCad's first-run dialog adds these library tables, and it never opens on a headless machine.
mkdir -p "$HOME/.config/kicad/11.0"
cp /usr/share/kicad/template/{sym,fp}-lib-table "$HOME/.config/kicad/11.0/"

# For the run recorder, which snapshots what KiCad has open through its IPC API.
python3 -m venv "$KIPY"
"$KIPY/bin/pip" install -q "kicad-python @ git+https://gitlab.com/kicad/code/kicad-python.git@$KICAD_PYTHON_COMMIT"

claude --version
codex --version
kicad-cli version

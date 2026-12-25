#!/usr/bin/env bash
# Sets up this Ubuntu 24.04 or newer machine for Backplane runs. Run it from a clone of the repo:
#   bench/harnesses/backplane/setup.sh
# It leaves no hub running; run.ts starts one per run.
set -euo pipefail
BACKPLANE_VERSION=v0.17.3
CLAUDE_CODE_VERSION=2.1.358
CODEX_VERSION=0.179.0
# Released kicad-python (0.9.3) has no KiCad.get_schematic, which the recorder calls.
KICAD_PYTHON_COMMIT=e696ecce8f5751f95ab1b2a7687cf60046eea592
PREFIX="$HOME/.local/share/backplane"
HERE=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.local/bin:$HOME/.bun/bin:$PATH"

sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq curl ca-certificates git jq ripgrep unzip zip python3 python3-pip python3-venv build-essential tmux \
	libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 \
	libpango-1.0-0 libcairo2 libasound2t64 libgl1 libegl1 libglu1-mesa libgtk-3-0t64
command -v node >/dev/null || {
	curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
	sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq nodejs
}

command -v bun >/dev/null || curl -fsSL https://bun.sh/install | bash
(cd "$HERE/../.." && bun install --frozen-lockfile)

curl -fsSL https://claude.ai/install.sh | bash -s "$CLAUDE_CODE_VERSION"
sudo npm install -g "@openai/codex@$CODEX_VERSION"

# The hub alone (no desktop app). Its installer starts a guard on a throwaway home; stop it so nothing keeps running.
curl -fsSL "https://github.com/BackplaneWorks/Backplane/releases/download/$BACKPLANE_VERSION/install.sh" |
	BACKPLANE_NO_DESKTOP_APP=1 BACKPLANE_HOME=/tmp/bp-install sh -s -- --quiet
backplane hub stop --home /tmp/bp-install
rm -rf /tmp/bp-install "$HOME/.config/backplane"

# The wire dictionaries the hub's CBOR replies are compressed with, from the same release's source.
curl -fsSL "https://raw.githubusercontent.com/BackplaneWorks/Backplane/$BACKPLANE_VERSION/native/host/src/wire_dict.rs" |
	python3 -c 'import json,re,sys; s=sys.stdin.read(); print(json.dumps({k.lower(): json.loads(re.search(r"pub const %s: &\[&str\] = &(\[.*?\]);" % k, s, re.S).group(1)) for k in ("KEYS", "WORDS")}))' \
		> "$PREFIX/pcbbench-wire-dict.json"

[ -n "$(ls -A "$PREFIX/kicad" 2>/dev/null)" ] || bun "$HERE/install-kicad.ts"

# The run recorder snapshots the boards open in KiCad through its IPC API.
python3 -m venv "$PREFIX/kipy"
"$PREFIX/kipy/bin/pip" install -q "kicad-python @ git+https://gitlab.com/kicad/code/kicad-python.git@$KICAD_PYTHON_COMMIT"

claude --version
codex --version
"$PREFIX"/kicad/*/bin/kicad-cli version

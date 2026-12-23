#!/usr/bin/env bash
# Sets up this Mac for Codex desktop runs. Run it from a clone of the repo, in Terminal in your desktop session:
#   bench/harnesses/codex-desktop/setup.sh
# The steps that need the GUI follow in README.md.
set -euo pipefail
CHATGPT_DMG_URL=https://persistent.oaistatic.com/codex-app-prod/ChatGPT.dmg
KICAD_NIGHTLIES=https://downloads.kicad.org/kicad/macos/explore/nightlies
KICAD_DMG_URL="${KICAD_DMG_URL:-$(curl -fsSL "$KICAD_NIGHTLIES" | grep -oE "$KICAD_NIGHTLIES/download/kicad-unified-universal-[^\"]+\.dmg" | head -1)}"
HERE=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.bun/bin:$PATH"

# A run lasts hours with nobody at the Mac, so it must not sleep, lock or update.
sudo pmset -a sleep 0 displaysleep 0 disksleep 0 powernap 0
defaults -currentHost write com.apple.screensaver idleTime -int 0
sysadminctl -screenLock off -password - || true
for k in AutomaticCheckEnabled AutomaticDownload AutomaticallyInstallMacOSUpdates CriticalUpdateInstall ConfigDataInstall; do
	sudo defaults write /Library/Preferences/com.apple.SoftwareUpdate "$k" -bool false
done
sudo defaults write /Library/Preferences/com.apple.commerce AutoUpdate -bool false

command -v bun >/dev/null || curl -fsSL https://bun.sh/install | bash
(cd "$HERE/../.." && bun install --frozen-lockfile)

install_dmg() { # url, then the paths inside the volume to copy into /Applications
	local url=$1 dmg mnt
	shift
	dmg=$(mktemp -d)/image.dmg
	curl -fsSL -o "$dmg" "$url"
	mnt=$(mktemp -d)
	hdiutil attach -nobrowse -readonly -mountpoint "$mnt" "$dmg" >/dev/null
	for p in "$@"; do sudo rm -rf "/Applications/$p" && sudo ditto "$mnt/$p" "/Applications/$p"; done
	hdiutil detach "$mnt" >/dev/null
	rm -f "$dmg"
}
install_dmg "$CHATGPT_DMG_URL" ChatGPT.app
install_dmg "$KICAD_DMG_URL" KiCad
echo "$KICAD_DMG_URL" | sudo tee /Applications/KiCad/SOURCE_DMG_URL >/dev/null

sudo mkdir -p /etc/codex
sudo tee /etc/codex/requirements.toml >/dev/null <<'EOF'
[features]
in_app_updates = false
EOF

mkdir -p ~/.codex ~/pcbbench-run
/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex --version
/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli version

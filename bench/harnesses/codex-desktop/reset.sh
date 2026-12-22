#!/usr/bin/env bash
# Clears the last run from this Mac: the app's key, the work folder and Codex's chats. Results stay in ~/pcbbench-results.
set -euo pipefail
osascript -e 'quit app "ChatGPT"' || true
sleep 3
launchctl unsetenv AI_GATEWAY_API_KEY
rm -rf ~/pcbbench-run ~/.codex/sessions ~/.codex/session_index.jsonl

clear_tables() { # database, then which tables
	[ -f "$1" ] || return 0
	for t in $(sqlite3 "$1" "SELECT name FROM sqlite_master WHERE type = 'table' AND $2"); do
		sqlite3 "$1" "DELETE FROM \"$t\""
	done
}
for db in ~/.codex/state_*.sqlite; do clear_tables "$db" "name IN ('threads', 'thread_read_receipts')"; done
for db in ~/.codex/thread_history_*.sqlite; do clear_tables "$db" "name NOT LIKE 'sqlite_%'"; done
clear_tables ~/.codex/sqlite/codex.db "name LIKE 'local_thread_catalog%'"

mkdir -p ~/pcbbench-run

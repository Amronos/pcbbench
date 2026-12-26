#!/usr/bin/env bash
# Clears the last run from this Mac: the work folder and Codex's chats. Results stay in ~/pcbbench-results.
set -euo pipefail
read -r -p "Delete $HOME/project and Codex chats? Type yes to continue: " answer
[[ $answer == yes ]] || exit 1
osascript -e 'quit app "ChatGPT"' || true
sleep 3
rm -rf ~/project ~/.codex/sessions ~/.codex/session_index.jsonl

clear_tables() { # database, then which tables
	[ -f "$1" ] || return 0
	for t in $(sqlite3 "$1" "SELECT name FROM sqlite_master WHERE type = 'table' AND $2"); do
		sqlite3 "$1" "DELETE FROM \"$t\""
	done
}
for db in ~/.codex/state_*.sqlite; do clear_tables "$db" "name IN ('threads', 'thread_read_receipts')"; done
for db in ~/.codex/thread_history_*.sqlite; do clear_tables "$db" "name NOT LIKE 'sqlite_%'"; done
clear_tables ~/.codex/sqlite/codex.db "name LIKE 'local_thread_catalog%'"

mkdir -p ~/project

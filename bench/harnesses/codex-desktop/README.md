# Codex desktop harness

Runs on a Mac with macOS 26 or newer, as an admin user in their desktop session, one run at a time. These scripts are untested.

## Set up

1. Clone the repo and run `bench/harnesses/codex-desktop/setup.sh` in Terminal. It installs the latest ChatGPT app with its bundled Codex, the latest KiCad nightly, bun and the repo's packages. It also turns off sleep, screen lock and automatic updates.
2. Give Terminal Accessibility access in System Settings → Privacy & Security, so `run.ts` can click the send button.
3. Open KiCad once. Pick the built-in libraries, untick both update checks, turn data collection off and allow access to Documents.
4. Open the ChatGPT app and sign in with the ChatGPT Pro account.
5. Run the smoke test below. Grant what Codex asks for:
   - Accessibility for Codex Computer Use.
   - Screen & System Audio Recording, by dragging `~/.codex/computer-use/Codex Computer Use.app` into the list, then Quit & Reopen.
   - Bypassing the system private window picker.
6. Run `reset.sh`.

## Run

On the Mac, from the repo:

```shell
bun bench/harnesses/codex-desktop/run.ts start <run-id>
```

`start` opens a new chat with the prompt filled in. It then clicks send at a fixed offset from the window's bottom-right corner. Check `filled.png` and `started.png` in the results; if the click missed, adjust `CLICK_SEND` in `run.ts`. The driver ends the run at the turn's end or at `WALL_CLOCK_LIMIT_HOURS`, and copies Codex's sessions to `~/pcbbench-results/<run-id>/`. If the driver dies, `run.ts wait <run-id>` picks the run up again.

After collecting the run, run `reset.sh`. Type `yes` to delete `~/project` and all Codex chats. `start` requires an empty `~/project` and no saved sessions.

For the smoke test, use the run id with a `--smoke` suffix and add `bench/harnesses/codex-desktop/smoke.md` after it.

Nobody answers prompts during a run, so an unexpected dialog stalls the run until the time limit. Leave the mouse and keyboard alone, because Computer Use drives them.

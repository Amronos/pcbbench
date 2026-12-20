# RP2350 first-spin acceptance

Can a PCBWay-assembled unit run every [requested feature](prompt.md) without hardware changes? Copy the [record](bringup-record.md) before testing. Keep results outside `runs/*/*/output`. These tests do not change the [design score](../../../RESULTS.md#complete-scores) or certify battery safety.

## Before power

Freeze the cohort and assign IDs before selecting units to test. Match the actual fabrication files, BOM, placement and assembly exceptions to the submitted run. Photograph both sides with the ID. Record every difference, including factory fixes. A quote or render isn't assembly evidence.

From the fitted parts, schematic and datasheets, mark probe points and set numeric rail windows, current limits by stage, thermal cutoff, charger targets and monitor tolerance **before** testing. Verify the firmware pin map. For example, PSRAM CS1 is [GPIO8 on Sprocket Opus](../../../runs/rp2350-devboard/sprocket--opus-5.5/output/README.md) but [GPIO0 on Backplane Fable](../../../runs/rp2350-devboard/backplane--fable-5.2/output/README.md). Don't reuse a universal image or infer a safe current from the routing rubric.

**Stop and disconnect all sources** for unexpected limiting, out-of-window rails, rapid heating, thermal cutoff, reverse feed or abnormal charge current. Save the trace and isolate the unit. Never raise a limit to clear a fault. Missing limits, uncertain polarity or inadequate equipment block the affected tests. Don't bypass a failed safety check.

## Bench sequence

Use known-good fixtures. Change wiring unpowered. Log actual values and raw evidence at each step, including failures.

1. **Cold inspection.** Check population, orientation, bridges, connector access and battery polarity against copper. With all sources removed, measure settled VBUS, BAT and regulated rail resistances to ground. Diode-check input protection. Resolve suspected shorts before power. The [review](../../../RESULTS.md#design-review) flags a reversed VBUS TVS on `backplane--gpt-6.1-sol`. Do not energize it. It also flags an obstructed slot on `codex-desktop--gpt-6.1-sol`. Mark SD as failed and never force a card.
2. **USB power.** No battery, host or peripherals. Apply current-limited 5 V through USB-C. Check startup and idle current, system, I/O and core rails and hottest part against the recorded limits. Only then use a protected data port with a single VBUS source.
3. **Boot and data.** Hold BOOTSEL through RUN reset. Verify RP2350 ROM enumeration in both plug orientations. Load the identified diagnostic via USB. Remove power fully, reconnect without BOOTSEL and verify the expected build ID from QSPI flash. RUN must restart it. Exchange and compare a USB payload in both orientations.
4. **Memory and peripherals.** Verify flash ID/capacity against BOM. Write address-dependent data then read back across the expected external PSRAM capacity, repeat inverted, require zero mismatches. Use a scratch microSD: write a test file, unmount, power cycle, remount and match hashes. Through Qwiic verify supply and pinout before connecting a 3.3 V sensor, then read its expected ID register. Command red, green, blue and off individually and observe each state.
5. **Radio.** Join a test Wi-Fi network and echo a nonce through a LAN peer. Separately connect a BLE peer and write/read a fresh nonce over GATT. Require exact matches on both links. A scan alone doesn't pass.
6. **Battery and power path.** Use a current-limited, source/sink single-cell simulator rated to absorb full charger output, not a real cell or source-only supply. Verify lead polarity and set safe voltage and both current limits. Boot on BAT alone, check for VBUS backfeed and compare reported voltage to a meter at two distinct in-range BAT settings. Both errors must meet tolerance.
7. At a fast-charge operating point with a fixed load and adequate USB budget, add USB, remove it, then restore it. Scope the regulated rail and track uptime independently of USB. Require uninterrupted operation within limits, discharge on BAT alone and measured charge into the simulator within the calculated range on USB. Approach the specified regulation voltage within simulator limits and verify current tapers without overvoltage. A charge LED isn't evidence of current flow.

## Report once per unit

Mark each check **pass** (criterion met with evidence), **fail** (observed violation), **blocked** (unsafe or missing prerequisite) or **untested** (not attempted). Give reasons for gaps. Unit outcome takes the first applicable state: fail, blocked, untested, otherwise pass. Keep the first outcome. Log retries separately with the same ID and a new attempt number.

Only the submitted design assembled as specified counts as unmodified. Normal programming and removable fixtures are allowed. Changed BOM, copper, assembly corrections, jumpers or repairs belong in a separate modified attempt. Repeat from cold inspection after rework. Never replace a failure with a repaired pass or count a repaired unit twice. If only corrected hardware exists, mark the original blocked and report the change.

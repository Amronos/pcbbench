# RP2350 first-spin record

Use the [protocol](bringup.md). Copy this section per run and lot. List every planned unit, including missing or untested units. Link each attempt below or to a separate record.

- Cohort ID / selection rule / date frozen:
- Run path / repository commit / protocol revision:
- Submitted fab, BOM and placement manifest (SHA-256) / actual build manifest and diff:
- PCBWay lot / assembly evidence / deviations and approvals:

| Unit ID | Received? | Original outcome | Reason / first attempt link | Modified or retry links and outcomes |
| ------- | --------- | ---------------- | --------------------------- | ------------------------------------ |
|         |           |                  |                             |                                      |

- Planned N = ___ received + ___ missing = ___ original passes + ___ failures + ___ blocked + ___ untested. Count missing as untested.
- Unmodified acceptance: ___ passes / ___ planned. Separately: ___ distinct modified units passed on first modified attempt / ___ distinct modified units.

## Attempt (copy per unit and attempt)

- Cohort / unit / attempt / UTC / operator:
- Original, retry or modified / parent attempt / changes, refs and before-after photos:
- Firmware source revision, pin map, build options, binary SHA-256 / host and tool versions:
- Instruments, fixtures, peers, test load / evidence directory keyed by cohort, unit and attempt:

### Limits before power

| Quantity                                              | Probe / mode | Target and allowable range with units | Basis (datasheet section or calculation) |
| ----------------------------------------------------- | ------------ | ------------------------------------- | ---------------------------------------- |
| VBUS, SYS, I/O, core (one row each)                   |              |                                       |                                          |
| USB startup, idle, active and charging limits         |              |                                       |                                          |
| Temperature cutoff                                    |              |                                       |                                          |
| BAT range, source and sink limits                     |              |                                       |                                          |
| Charge current, regulation voltage and backfeed limit |              |                                       |                                          |
| Monitor error tolerance                               |              |                                       |                                          |

### Measurements

Split rows as needed. Link raw logs, traces or photos by filename. Use pass, fail, blocked or untested for every row.

| Check                                               | Expected | Actual (include units) | Status | Evidence / reason |
| --------------------------------------------------- | -------- | ---------------------- | ------ | ----------------- |
| Assembly, polarity and access                       |          |                        |        |                   |
| Rail resistances (Ω), TVS drops (V)                 |          |                        |        |                   |
| USB startup/idle (mA), rails (V), hot spot (°C)     |          |                        |        |                   |
| BOOTSEL enumeration and USB echo, A/B orientations  |          |                        |        |                   |
| Flash ID/bytes, cold boot and RUN build IDs         |          |                        |        |                   |
| PSRAM bytes tested / errors per pattern             |          |                        |        |                   |
| microSD file bytes and hashes before/after          |          |                        |        |                   |
| Qwiic V, address, register and ID                   |          |                        |        |                   |
| RGB sequence                                        |          |                        |        |                   |
| Wi-Fi peer and echo                                 |          |                        |        |                   |
| BLE peer and GATT readback                          |          |                        |        |                   |
| BAT boot, VBUS backfeed                             |          |                        |        |                   |
| BAT meter / reported / error (mV), point 1          |          |                        |        |                   |
| BAT meter / reported / error (mV), point 2          |          |                        |        |                   |
| USB add/drop/restore: rail min/max, uptime, resets  |          |                        |        |                   |
| BAT current per state (mA, positive into simulator) |          |                        |        |                   |
| Regulation (V), taper (mA), peak temperature (°C)   |          |                        |        |                   |

Attempt outcome / first failure or stop / isolation and next action:

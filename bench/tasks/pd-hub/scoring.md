# PD hub: 70 task points

The common 30 cover manufacturing and shared layout checks. This task scores what a populated board can do. Each check names the evidence it tests.

| Points | Evidence and reason                                                                                                                                                                                                                                                             |
| -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|     10 | Hub startup: 2 each for core and I/O supplies, clock, reset and bias together, and boot configuration. A blank flash footprint cannot establish boot.                                                                                                                           |
|     17 | Gen 2 wiring: 5 for the shared laptop link, 3 for each of two C and two A outputs. Each needs both directions, TX coupling and continuous copper. C also needs both orientations, paired mux banks and selection. USB 2 wiring can identify a socket but earns no Gen 2 credit. |
|      5 | One geometry point per link, split across unique pair sections. A mux trunk counts once. Check ≤0.5 mm planar mismatch, equal via counts and ≤0.6 mm same-layer spacing over ≥70% of each leg. These screens cannot establish impedance or an open eye.                         |
|     12 | Three per downstream port for a separate switched VBUS output with a routed supply, enable and fixed or resistor-set limit. A switch and its setting protect one load, so score them together.                                                                                  |
|     12 | Charging hardware: 2 for each PD CC interface, 5 for the switched power path, 3 for the 5 A trace, via and shunt screen. Do not score trace width again or infer reverse blocking from connectivity.                                                                            |
|     14 | Charging in use: 4 for laptop charging and USB host roles, 3 for voltage and cable selection, 2 for enforcing those controls, 3 for input authorization and local loads, 2 for a supported 100 W laptop offer.                                                                  |

An unisolated charger-to-host tie is catastrophic. Losing both host orientations is fundamental. A lost port, independent protection or charging feature is major. Geometry and thermal estimates alone never set a cap. Unsupported topologies and missing evidence score zero as `unverified`.

[Reviews](review.ts) cite the immutable run files and require the run ID and parsed-board fingerprint. The [power review](power.md) credits a 100 W budget with any compatible charger. A 95 W ceiling costs two points without a cap. Offering more than the charger authorized is a separate fault.

See the [controller startup](core.md), [converter](converters.md), [interface](interfaces.md) and [routing](routing.md) checks. We score the boot circuit independently of access to vendor firmware.

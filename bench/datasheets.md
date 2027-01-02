# What the chip checks cover

KiCad compares the schematic with the PCB. That comparison can miss the same error in both files. The checks below use manufacturer pin numbers and inspect the fitted parts, connections and values independently of the symbol's declared pin types. Follow each link for sources, package variants, test conditions and gaps.

| Circuit   | Checks                                                                                                                                                                                                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| USB hub   | [Controller supplies, configuration and startup](tasks/pd-hub/core.md), [interface chips and logic](tasks/pd-hub/interfaces.md), [converters](tasks/pd-hub/converters.md), [charging policy and port switches](tasks/pd-hub/power.md), [open connections](tasks/pd-hub/routing.md) |
| NVMe      | [JMS583 timing, oscillator and bias](tasks/usb-nvme/jms583.md), [regulators and input switches](tasks/usb-nvme/supply.md), [host and SSD power](tasks/usb-nvme/power.md)                                                                                                           |
| RP2350    | [Processor, radio and memories](tasks/rp2350-devboard/devices.md), [charging, source changes and voltage sensing](tasks/rp2350-devboard/scoring.md)                                                                                                                                |
| All three | [USB protection and ground connections](emc.md), [schematic and fabrication comparisons](manufacturing.md)                                                                                                                                                                         |

## Serial flash on the USB boards

The bridge and hub checks trace select, output, input and clock to pins 1, 2, 5 and 6 of the eight-pin flash, with ground on 4 and supply on 8. In single-bit mode, pins 3 and 7 can control write protection and hold. Check the actual mode before interpreting them as logic inputs. The NVMe check looks for a high level or pull-up on both. The VIA check traces the bus but does not check status register defaults.

- Winbond 150 mil SOIC: [W25X10CLSNIG rev G, pp. 5–6](https://cms.nacsemi.com/content/AuthDatasheets/Winbond/w25x10cl_revg%20021714.pdf), [W25X20CLSNIG rev F, pp. 5–6](https://www.mouser.com/datasheet/2/949/w25x20cl_revf_20150806-1489633.pdf), [W25X40CLSNIG rev F, pp. 5–7](https://www.mouser.com/datasheet/2/949/w25x40cl_f_20140325-1489812.pdf).
- Winbond 208 mil SOIC: [W25Q16JVSSIQ rev I, pp. 5, 7, 14](https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/6661/W25Q16JV.pdf). GigaDevice SOP8: [GD25Q16ETIGR rev 1.3, pp. 5–6, 8, 48–49](https://download.gigadevice.com/Datasheet/DS-00473-GD25Q16E-Rev1.3.pdf).

These checks cannot determine what bytes a factory will program. The Codex hub's W25Q32JVSNIQ stores a separate power-controller configuration. Its missing image is documented in the [power review](tasks/pd-hub/power.md). The grader does not decode or execute flash images.

The checks cover selected requirements, not every line in each datasheet. The [simulations](simulation/README.md) show which results depend on assumed loads and component models. They do not replace measurements on an assembled board.

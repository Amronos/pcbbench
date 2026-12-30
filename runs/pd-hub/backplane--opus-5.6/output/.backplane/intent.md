# Goal
A USB-C hub that PCBWay can fabricate and fully assemble: 10 Gb/s USB, and a USB-C PD input that charges the laptop through the upstream port at up to 100 W.
# Parts
- usbc-hub: `boards/usbc-hub/`, the hub circuit board, to be ordered (assembled)
# Notes
- 1 upstream USB-C at 10 Gb/s, 1 USB-C PD charger input, 2 downstream USB-C and 2 downstream USB-A at 10 Gb/s.
- Overcurrent protection on each downstream port.
- Own design: not copied from a board, not built around a development board. Datasheets and reference designs are fine.
- PCBWay sources and fits every component.
- Deliver the KiCad project, a `fab/` folder and a `README.md`.

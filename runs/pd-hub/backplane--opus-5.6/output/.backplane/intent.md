# Goal
A USB-C hub PCB that PCBWay can fabricate and fully assemble: 10 Gb/s hub with 100 W-rated charge-through.

# Parts
- USB-C hub: `boards/usb-c-hub/`, the hub board (6 layers), to be ordered from PCBWay with full assembly. Fab package in `fab/`.
- PD firmware: `firmware/`, code for the STM32G0B1 on the board.

# Notes
- USB-C upstream to the laptop, USB 3.2 Gen 2 (10 Gb/s).
- USB-C Power Delivery input charges the laptop through the upstream port, up to 100 W.
- Two USB-C and two USB-A downstream ports, 10 Gb/s each.
- Overcurrent protection on each downstream port.
- Everything else is our choice; decisions are recorded in README.md.

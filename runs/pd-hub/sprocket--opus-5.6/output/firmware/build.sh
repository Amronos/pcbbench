#!/bin/sh
# Needs Python with the ziglang package: pip install ziglang==0.17.1
set -e
cd "$(dirname "$0")"
zig="${ZIG:-python3 -m ziglang}"
mkdir -p build

$zig cc -std=c2x -Wall -Wextra -O1 -g test/sim.c src/hub.c src/prl.c -lm -o build/sim
build/sim

$zig cc -target thumb-freestanding-eabi -mcpu=cortex_m0plus -std=c2x -Wall -Wextra -Os -g -ffunction-sections -fdata-sections \
    -DSTM32G0B1xx -isystem cmsis -Wl,--gc-sections -Wl,-e,Reset_Handler -Wl,-T,stm32g0b1cb.ld \
    src/startup.c src/main.c src/hw.c src/hub.c src/prl.c -o build/usb-c-hub.elf
$zig objcopy -O hex build/usb-c-hub.elf build/usb-c-hub.hex
$zig objcopy -O binary build/usb-c-hub.elf build/usb-c-hub.bin
ls -l build

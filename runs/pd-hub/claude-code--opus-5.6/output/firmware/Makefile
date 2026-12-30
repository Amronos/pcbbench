# CMSIS device headers: https://github.com/STMicroelectronics/cmsis-device-g0 , core headers: ARM CMSIS 5
DEV  ?= ../../cmsis-device-g0/Include
CORE ?= ../../CMSIS_5/CMSIS/Core/Include
CC = arm-none-eabi-gcc
CF = -mcpu=cortex-m0plus -mthumb -Os -g -std=gnu11 -Wall -Wextra -ffunction-sections -fdata-sections -isystem $(DEV) -isystem $(CORE)
SRC = src/startup.c src/board.c src/hub.c src/pd.c
.PHONY: all test clean
all: build/usbc_hub_fw.hex
build/usbc_hub_fw.elf: $(SRC) src/pd.h src/hub.h stm32g0b1cb.ld
	mkdir -p build && $(CC) $(CF) $(SRC) -T stm32g0b1cb.ld -nostartfiles --specs=nano.specs --specs=nosys.specs -Wl,--gc-sections -Wl,-Map=build/fw.map -o $@
	arm-none-eabi-size $@
build/usbc_hub_fw.hex: build/usbc_hub_fw.elf
	arm-none-eabi-objcopy -O ihex $< $@ && arm-none-eabi-objcopy -O binary $< build/usbc_hub_fw.bin
test:
	mkdir -p build && gcc -O2 -Wall -Wextra -o build/sim test/sim.c src/pd.c src/hub.c && build/sim
clean:
	rm -rf build

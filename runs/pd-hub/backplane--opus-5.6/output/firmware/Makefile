# make: build/hub-pd.hex and .bin    make test: host simulation of the PD policy
CC = arm-none-eabi-gcc
F = -mcpu=cortex-m0plus -mthumb -Os -g -std=gnu11 -Wall -Wextra -Wno-sign-compare -ffunction-sections -ffreestanding -DSTM32G0B1xx -isystem cmsis
L = -T stm32g0b1cb.ld -nostartfiles --specs=nano.specs --specs=nosys.specs -Wl,--gc-sections
all: build/hub-pd.hex
build/hub-pd.hex: src/pd.c src/board.c src/pd.h stm32g0b1cb.ld
	mkdir -p build
	$(CC) $(F) $(L) -o build/hub-pd.elf src/pd.c src/board.c
	arm-none-eabi-objcopy -O ihex build/hub-pd.elf $@
	arm-none-eabi-objcopy -O binary build/hub-pd.elf build/hub-pd.bin
	arm-none-eabi-size build/hub-pd.elf
test:
	mkdir -p build
	gcc -g -fsanitize=address,undefined -Wall -Wextra -Wno-sign-compare -o build/test_pd test/test_pd.c src/pd.c
	./build/test_pd
.PHONY: all test

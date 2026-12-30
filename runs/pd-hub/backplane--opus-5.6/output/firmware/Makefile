# make        build/usbc-hub.{elf,hex,bin}    make test   host tests of the PD policy
CC      = arm-none-eabi-gcc
CORE    = src/prl.c src/sink.c src/upport.c src/hub.c
SRC     = $(CORE) src/ucpd.c src/main.c src/startup.c
CFLAGS  = -mcpu=cortex-m0plus -mthumb -std=gnu11 -Os -g -Wall -Wextra -Wno-override-init \
          -ffunction-sections -fdata-sections -DSTM32G0B1xx -isystem cmsis
LDFLAGS = -nostartfiles -T stm32g0b1cb.ld -Wl,--gc-sections --specs=nano.specs

all: build/usbc-hub.hex build/usbc-hub.bin
build/usbc-hub.elf: $(SRC) $(wildcard src/*.h) stm32g0b1cb.ld
	@mkdir -p build
	$(CC) $(CFLAGS) $(SRC) $(LDFLAGS) -o $@
	arm-none-eabi-size $@
build/%.hex: build/%.elf
	arm-none-eabi-objcopy -O ihex $< $@
build/%.bin: build/%.elf
	arm-none-eabi-objcopy -O binary $< $@
test: $(CORE) test/test_hub.c
	@mkdir -p build
	cc -std=c11 -Wall -Wextra -g -fsanitize=address,undefined $^ -o build/test_hub
	build/test_hub
flash: build/usbc-hub.bin
	dfu-util -a 0 -s 0x08000000:leave -D $<
clean:
	rm -rf build
.PHONY: all test flash clean

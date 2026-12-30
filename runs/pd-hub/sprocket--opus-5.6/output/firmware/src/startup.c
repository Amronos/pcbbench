#include <stdint.h>
#include "stm32g0xx.h"

extern uint32_t _stack_top, _data_load, _data_start, _data_end, _bss_start, _bss_end;
int main(void);
void SysTick_Handler(void);
void USB_UCPD1_2_IRQHandler(void);

void Reset_Handler(void)
{
    uint32_t *from = &_data_load;
    for (volatile uint32_t *to = &_data_start; to < &_data_end;)
        *to++ = *from++;
    for (volatile uint32_t *to = &_bss_start; to < &_bss_end;)
        *to++ = 0;
    main();
    NVIC_SystemReset();
}

static void fault(void) { NVIC_SystemReset(); }

/* The bootloader does not move the vector table, so it stays at the start of flash. */
__attribute__((section(".vectors"), used)) static void (*const vectors[16 + 32])(void) = {
    (void (*)(void))&_stack_top, Reset_Handler, fault, fault,
    [15] = SysTick_Handler,
    [16 + USB_UCPD1_2_IRQn] = USB_UCPD1_2_IRQHandler,
};

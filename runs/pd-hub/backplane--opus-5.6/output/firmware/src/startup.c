#include "stm32g0xx.h"
extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
int main(void);
void Reset_Handler(void);
void USB_UCPD1_2_IRQHandler(void);

/* The watchdog (or a debugger) takes it from here. */
void Default_Handler(void) { for (;;) {} }

void Reset_Handler(void)
{
    uint32_t *s = &_sidata, *d = &_sdata;
    while (d < &_edata) *d++ = *s++;
    for (d = &_sbss; d < &_ebss;) *d++ = 0;
    SCB->VTOR = FLASH_BASE;
    main();
    for (;;) {}
}

typedef void (*vec_t)(void);
__attribute__((section(".vectors"), used)) static const vec_t vectors[16 + 32] = {
    [0] = (vec_t)&_estack,
    [1] = Reset_Handler,
    [2] = Default_Handler,
    [3] = Default_Handler,
    [11] = Default_Handler,
    [14] = Default_Handler,
    [15] = Default_Handler,
    [16 ... 47] = Default_Handler,
    [16 + USB_UCPD1_2_IRQn] = USB_UCPD1_2_IRQHandler,
};

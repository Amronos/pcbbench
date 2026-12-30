/* Vector table and C start-up for STM32G0B1 */
#include <stdint.h>
extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss; int main(void); void USB_UCPD1_2_IRQHandler(void);
void Reset_Handler(void) {
    uint32_t *s = &_sidata, *d = &_sdata; while (d < &_edata) *d++ = *s++;
    for (d = &_sbss; d < &_ebss;) *d++ = 0;
    main(); for (;;) { }
}
void Default_Handler(void) { for (;;) { } }                   /* the watchdog restarts the chip */
__attribute__((section(".isr_vector"), used)) void *const vectors[16 + 31] = {
    &_estack, (void *)Reset_Handler, [2 ... 23] = (void *)Default_Handler, [25 ... 46] = (void *)Default_Handler, [16 + 8] = (void *)USB_UCPD1_2_IRQHandler };

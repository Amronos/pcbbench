/* STM32G0B1CBT6 board layer: clocks, pins, ADC, both UCPD peripherals. Register use follows RM0444 rev 6. */
#include "stm32g0b1xx.h"
#include "pd.h"

uint32_t SystemCoreClock = 64000000;
static UCPD_TypeDef *const U[NPORT] = { [CHG] = UCPD2, [UP] = UCPD1 };   /* J1 on PD0/PD2, J2 on PA8/PB15 */
static const uint32_t STROBE[NPORT] = { SYSCFG_CFGR1_UCPD2_STROBE, SYSCFG_CFGR1_UCPD1_STROBE };
static struct { uint8_t tx[32], rx[32]; volatile uint8_t txn, txi, rxi, sop; volatile bool busy; uint32_t t; } B[NPORT];
static volatile uint16_t adc[5];
static volatile uint32_t ms;
struct pd_info info;                             /* watch this with a debugger */

/* ---- pins: port, bit, active low */
struct pin { GPIO_TypeDef *g; uint8_t b; bool inv, od; };
static const struct pin OUT[NSW] = {
    [SW_BUCKIN] = { GPIOB, 0, 0, 0 }, [SW_HV] = { GPIOB, 1, 0, 0 }, [SW_SRC5] = { GPIOB, 2, 0, 0 }, [SW_SINK] = { GPIOB, 10, 0, 0 },
    [SW_BUCK] = { GPIOB, 11, 0, 0 }, [SW_DISCH] = { GPIOC, 6, 0, 0 }, [SW_VCONN] = { GPIOB, 12, 0, 0 }, [SW_VCONN1] = { GPIOB, 13, 0, 0 },
    [SW_VCONN2] = { GPIOB, 14, 0, 0 }, [SW_MUX_ON] = { GPIOB, 6, 1, 1 }, [SW_MUX_CC1] = { GPIOB, 5, 0, 0 }, [SW_VBUS_DET] = { GPIOB, 4, 0, 1 },
    [SW_HUB_RUN] = { GPIOB, 3, 0, 1 }, [SW_PORTS_1A5] = { GPIOB, 8, 0, 1 }, [SW_LED_PD] = { GPIOA, 11, 1, 1 }, [SW_LED_FAULT] = { GPIOA, 12, 1, 1 },
};
static const struct pin IN[NGOOD] = {            /* open-drain status outputs, internal pull-ups */
    [PG_BUCKIN] = { GPIOC, 14, 0, 0 }, [PG_HV] = { GPIOA, 7, 0, 0 }, [PG_SRC5] = { GPIOC, 15, 0, 0 }, [PG_BUCK] = { GPIOA, 15, 0, 0 },
    [OK_VCONN] = { GPIOC, 7, 0, 0 }, [OK_TPD] = { GPIOB, 9, 0, 0 },
};
static void put(struct pin p, bool on) { p.g->BSRR = 1u << (p.b + (on == p.inv ? 16 : 0)); }
static void mode(struct pin p, uint32_t m, uint32_t pull)
{
    p.g->PUPDR = (p.g->PUPDR & ~(3u << 2 * p.b)) | pull << 2 * p.b;
    p.g->OTYPER = (p.g->OTYPER & ~(1u << p.b)) | (uint32_t)p.od << p.b;
    p.g->MODER = (p.g->MODER & ~(3u << 2 * p.b)) | m << 2 * p.b;
}
void hal_sw(enum sw s, bool on)
{
    put(OUT[s], on);
    if (s == SW_PORTS_1A5) { put((struct pin){ GPIOF, 1, 0, 1 }, on); put((struct pin){ GPIOB, 7, 0, 0 }, on); }  /* CMODE_4, BC_EN */
}
bool hal_good(enum good g) { return IN[g].g->IDR >> IN[g].b & 1; }

uint32_t hal_ms(void) { return ms; }
uint32_t hal_us(void) { return TIM2->CNT; }
void hal_lock(void) { __disable_irq(); }
void hal_unlock(void) { __enable_irq(); }
void SysTick_Handler(void) { ms++; }

int hal_sense(enum sense s)
{
    int32_t mv(int k) { return adc[k] * 3300 / 4096; }          /* order: PA0 PA1 PA2 PA3 PA6 */
    switch (s) {
    case V_CHG: return mv(0) * 115 / 15;
    case V_UP: return mv(1) * 115 / 15;
    case V_5V: return mv(4) * 2;
    case I_HV: return mv(2) * 1000 / 107;                       /* 182 uA/A into 590 R */
    case I_BUCK: return mv(3) * 1000 / 137;                     /* 182 uA/A into 750 R */
    default: return 0;
    }
}

/* ---- UCPD */
void hal_cc(int p, enum cc_mode m, int cc)
{
    hal_lock();
    uint32_t cr = U[p]->CR & ~(UCPD_CR_ANAMODE | UCPD_CR_ANASUBMODE | UCPD_CR_CCENABLE | UCPD_CR_TXSEND | UCPD_CR_TXHRST);
    if (m == CC_RD) cr |= UCPD_CR_ANAMODE;
    if (m == CC_RP) cr |= UCPD_CR_ANASUBMODE;                   /* Rp 3 A */
    if (m != CC_OPEN) cr |= (cc ? (uint32_t)cc : 3u) << UCPD_CR_CCENABLE_Pos;
    U[p]->CR = cr;
    SYSCFG->CFGR1 |= STROBE[p];                                 /* hand over from the dead-battery pull-downs */
    hal_unlock();
}
void hal_rp_ng(int p, bool ng)
{
    hal_lock();
    U[p]->CR = (U[p]->CR & ~(UCPD_CR_ANASUBMODE | UCPD_CR_TXSEND | UCPD_CR_TXHRST)) | (ng ? 2u : 3u) << UCPD_CR_ANASUBMODE_Pos;
    hal_unlock();
}
int hal_cc_level(int p, int cc)
{
    return U[p]->SR >> (cc == 1 ? UCPD_SR_TYPEC_VSTATE_CC1_Pos : UCPD_SR_TYPEC_VSTATE_CC2_Pos) & 3;
}
void hal_rx(int p, bool on, int cc)
{
    hal_lock();
    uint32_t cr = U[p]->CR & ~(UCPD_CR_PHYRXEN | UCPD_CR_PHYCCSEL | UCPD_CR_TXSEND | UCPD_CR_TXHRST);
    if (on) cr |= UCPD_CR_PHYRXEN | (cc == 2 ? UCPD_CR_PHYCCSEL : 0);
    U[p]->CR = cr; B[p].busy = false;
    hal_unlock();
}
void hal_tx(int p, int sop, const uint8_t *d, int n)
{
    enum { S1 = 0x18, S2 = 0x11, S3 = 0x06 };                   /* K-codes, first one in the low bits */
    for (int i = 0; i < n; i++) B[p].tx[i] = d[i];
    B[p].txn = n; B[p].txi = 0; B[p].busy = true; B[p].t = hal_us();
    U[p]->TX_ORDSET = sop == SOP ? S1 | S1 << 5 | S1 << 10 | S2 << 15 : S1 | S1 << 5 | S3 << 10 | S3 << 15;
    U[p]->TX_PAYSZ = n;
    U[p]->CR = (U[p]->CR & ~UCPD_CR_TXMODE) | UCPD_CR_TXSEND;
}
bool hal_tx_busy(int p) { return B[p].busy && hal_us() - B[p].t < 3000; }
void hal_tx_hard_reset(int p) { hal_lock(); U[p]->CR |= UCPD_CR_TXHRST; hal_unlock(); }

static void ucpd_irq(int p)
{
    UCPD_TypeDef *u = U[p]; uint32_t sr = u->SR;
    while (u->SR & UCPD_SR_RXNE) { uint8_t c = u->RXDR; if (B[p].rxi < sizeof B[p].rx) B[p].rx[B[p].rxi++] = c; }
    if (sr & UCPD_SR_TXIS) { if (B[p].txi < B[p].txn) u->TXDR = B[p].tx[B[p].txi++]; else u->TXDR = 0; }
    if (sr & (UCPD_SR_TXMSGSENT | UCPD_SR_TXMSGDISC | UCPD_SR_TXMSGABT)) {
        u->ICR = UCPD_ICR_TXMSGSENTCF | UCPD_ICR_TXMSGDISCCF | UCPD_ICR_TXMSGABTCF | UCPD_ICR_TXUNDCF;
        B[p].busy = false; pd_tx_done_isr(p, sr & UCPD_SR_TXMSGSENT);
    }
    if (sr & UCPD_SR_RXHRSTDET) { u->ICR = UCPD_ICR_RXHRSTDETCF; pd_hard_reset_isr(p); }
    if (sr & UCPD_SR_RXMSGEND) {
        u->ICR = UCPD_ICR_RXMSGENDCF | UCPD_ICR_RXOVRCF;
        int n = B[p].rxi; B[p].rxi = 0;
        if (!(sr & UCPD_SR_RXERR) && n == (int)(u->RX_PAYSZ & 0x3ff)) pd_rx_isr(p, B[p].sop, B[p].rx, n);
    } else if (sr & UCPD_SR_RXORDDET) { u->ICR = UCPD_ICR_RXORDDETCF; B[p].sop = u->RX_ORDSET & 7; B[p].rxi = 0; }
}
void USB_UCPD1_2_IRQHandler(void) { ucpd_irq(CHG); ucpd_irq(UP); }

static void ucpd_init(int p)
{
    UCPD_TypeDef *u = U[p];
    /* 16 MHz / 2 = 8 MHz; /13 = 615 kHz half-bit clock (308 kb/s); window 16 us; gap divider 16 */
    u->CFG1 = 12u << UCPD_CFG1_HBITCLKDIV_Pos | 15u << UCPD_CFG1_IFRGAP_Pos | 9u << UCPD_CFG1_TRANSWIN_Pos |
              1u << UCPD_CFG1_PSC_UCPDCLK_Pos | 0x0bu << UCPD_CFG1_RXORDSETEN_Pos;      /* SOP, SOP', Hard Reset */
    u->CFG1 |= UCPD_CFG1_UCPDEN;
    u->IMR = UCPD_IMR_TXISIE | UCPD_IMR_TXMSGDISCIE | UCPD_IMR_TXMSGSENTIE | UCPD_IMR_TXMSGABTIE | UCPD_IMR_RXNEIE |
             UCPD_IMR_RXORDDETIE | UCPD_IMR_RXHRSTDETIE | UCPD_IMR_RXMSGENDIE;
}

static void clocks(void)
{
    FLASH->ACR = (FLASH->ACR & ~FLASH_ACR_LATENCY) | 2u | FLASH_ACR_PRFTEN | FLASH_ACR_ICEN;
    while ((FLASH->ACR & FLASH_ACR_LATENCY) != 2u) {}
    RCC->PLLCFGR = 2u << RCC_PLLCFGR_PLLSRC_Pos | 8u << RCC_PLLCFGR_PLLN_Pos | 1u << RCC_PLLCFGR_PLLR_Pos | RCC_PLLCFGR_PLLREN;
    RCC->CR |= RCC_CR_PLLON; while (!(RCC->CR & RCC_CR_PLLRDY)) {}
    RCC->CFGR = (RCC->CFGR & ~RCC_CFGR_SW) | 2u; while ((RCC->CFGR >> RCC_CFGR_SWS_Pos & 7) != 2) {}
    RCC->IOPENR |= RCC_IOPENR_GPIOAEN | RCC_IOPENR_GPIOBEN | RCC_IOPENR_GPIOCEN | RCC_IOPENR_GPIODEN | RCC_IOPENR_GPIOFEN;
    RCC->AHBENR |= RCC_AHBENR_DMA1EN;
    RCC->APBENR1 |= RCC_APBENR1_TIM2EN | RCC_APBENR1_UCPD1EN | RCC_APBENR1_UCPD2EN | RCC_APBENR1_PWREN;
    RCC->APBENR2 |= RCC_APBENR2_SYSCFGEN | RCC_APBENR2_ADCEN;
    (void)RCC->APBENR2;
    TIM2->PSC = 63; TIM2->EGR = TIM_EGR_UG; TIM2->CR1 = TIM_CR1_CEN;
    SysTick_Config(SystemCoreClock / 1000);
}
static void adc_init(void)
{
    ADC1->CR = ADC_CR_ADVREGEN; for (uint32_t t = hal_us(); hal_us() - t < 30;) {}
    ADC1->CFGR2 = 2u << ADC_CFGR2_CKMODE_Pos;                   /* PCLK / 4 = 16 MHz */
    ADC1->CR |= ADC_CR_ADCAL; while (ADC1->CR & ADC_CR_ADCAL) {}
    ADC1->ISR = ADC_ISR_ADRDY; ADC1->CR |= ADC_CR_ADEN; while (!(ADC1->ISR & ADC_ISR_ADRDY)) {}
    ADC1->SMPR = 7;                                             /* 160.5 cycles */
    ADC1->ISR = ADC_ISR_CCRDY; ADC1->CHSELR = 1 << 0 | 1 << 1 | 1 << 2 | 1 << 3 | 1 << 6; while (!(ADC1->ISR & ADC_ISR_CCRDY)) {}
    DMAMUX1_Channel0->CCR = 5;                                  /* ADC request */
    DMA1_Channel1->CPAR = (uint32_t)&ADC1->DR; DMA1_Channel1->CMAR = (uint32_t)adc; DMA1_Channel1->CNDTR = 5;
    DMA1_Channel1->CCR = DMA_CCR_MSIZE_0 | DMA_CCR_PSIZE_0 | DMA_CCR_MINC | DMA_CCR_CIRC | DMA_CCR_EN;
    ADC1->CFGR1 = ADC_CFGR1_CONT | ADC_CFGR1_DMAEN | ADC_CFGR1_DMACFG | ADC_CFGR1_OVRMOD;
    ADC1->CR |= ADC_CR_ADSTART;
    for (uint32_t t = hal_us(); hal_us() - t < 500;) {}
}

int main(void)
{
    clocks();
    for (int s = 0; s < NSW; s++) {                             /* level first, then drive: no glitch on the switches */
        hal_sw(s, s == SW_SINK || s == SW_HUB_RUN || s == SW_VBUS_DET);
        mode(OUT[s], 1, 0);
    }
    mode((struct pin){ GPIOF, 1, 0, 1 }, 1, 0); mode((struct pin){ GPIOB, 7, 0, 0 }, 1, 0);
    for (int g = 0; g < NGOOD; g++) mode(IN[g], 0, 1);
    mode((struct pin){ GPIOF, 0, 0, 0 }, 0, 1);                 /* PG_SINK, not used by the policy */
    adc_init();
    ucpd_init(CHG); ucpd_init(UP);
    pd_init();
    NVIC_EnableIRQ(USB_UCPD1_2_IRQn);
    IWDG->KR = 0xcccc; IWDG->KR = 0x5555; IWDG->PR = 3; IWDG->RLR = 1000; while (IWDG->SR) {}      /* 1 s */
    for (;;) { pd_task(); pd_info(&info); IWDG->KR = 0xaaaa; }
}

/* ---- start-up */
extern uint32_t _sidata, _sdata, _edata, _sbss, _ebss, _estack;
void Reset_Handler(void)
{
    for (uint32_t *s = &_sidata, *d = &_sdata; d < &_edata;) *d++ = *s++;
    for (uint32_t *d = &_sbss; d < &_ebss;) *d++ = 0;
    main(); for (;;) {}
}
void Default_Handler(void) { NVIC_SystemReset(); }
#define WEAK __attribute__((weak, alias("Default_Handler")))
void NMI_Handler(void) WEAK; void HardFault_Handler(void) WEAK;
__attribute__((section(".isr_vector"), used)) static void (*const vectors[48])(void) = {
    (void (*)(void))&_estack, Reset_Handler, NMI_Handler, HardFault_Handler, [14] = Default_Handler, [15] = SysTick_Handler,
    [16 ... 47] = Default_Handler, [16 + USB_UCPD1_2_IRQn] = USB_UCPD1_2_IRQHandler,
};

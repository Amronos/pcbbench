/* STM32G0B1CBT6 board layer: clocks, GPIO, ADC, I2C (TCPP03), UCPD PHY. Register level, no HAL. */
#include "stm32g0b1xx.h"
#include "hub.h"
#include <string.h>
#define VDDA_MV 3318u
/* ---------------------------------------------------------------- GPIO */
#define PIN(port, n) ((port) << 4 | (n))
enum { A, B, C, D, F = 5 };
#define P_FLG1 PIN(B, 0)
#define P_FLG2 PIN(B, 1)
#define P_EN1 PIN(B, 2)
#define P_EN2 PIN(B, 10)
#define P_SRC5V PIN(B, 11)
#define P_SNKOFF PIN(B, 12)
#define P_HUB_RST PIN(B, 13)
#define P_HUB_VBUS PIN(B, 14)
#define P_MUX_SEL PIN(A, 15)
#define P_MUX_OE PIN(B, 3)
#define P_C1_HI PIN(B, 4)
#define P_C2_HI PIN(B, 5)
#define P_DS_CHG PIN(C, 15)
#define P_LED_PD PIN(C, 6)
#define P_LED_HOST PIN(C, 7)
#define P_LED_FLT PIN(A, 11)
#define P_EFUSE_FLT PIN(C, 13)
static GPIO_TypeDef *gp(int p) { return (GPIO_TypeDef *)(IOPORT_BASE + 0x400u * (uint32_t)(p >> 4)); }
enum { M_IN = 0, M_OUT = 1, M_AF = 2, M_AN = 3 };
static void mode(int p, int m) { GPIO_TypeDef *g = gp(p); int n = p & 15; g->MODER = (g->MODER & ~(3u << 2 * n)) | (uint32_t)m << 2 * n; }
static void set(int p, bool v) { gp(p)->BSRR = v ? 1u << (p & 15) : 1u << ((p & 15) + 16); }
static bool get(int p) { return gp(p)->IDR >> (p & 15) & 1; }
static void af(int p, int a) { GPIO_TypeDef *g = gp(p); int n = p & 15; g->AFR[n >> 3] = (g->AFR[n >> 3] & ~(15u << 4 * (n & 7))) | (uint32_t)a << 4 * (n & 7); mode(p, M_AF); }
static void out(int p, bool v) { set(p, v); mode(p, M_OUT); }

uint32_t pd_hw_now(void) { return TIM2->CNT; }
static void delay_us(uint32_t us) { uint32_t t = TIM2->CNT; while (TIM2->CNT - t < us) { } }

/* ---------------------------------------------------------------- ADC: PA0..PA4, DMA circular */
static volatile uint16_t adc[5];
static void adc_init(void) {
    DMAMUX1_Channel0->CCR = 5;                               /* ADC request */
    DMA1_Channel1->CPAR = (uint32_t)&ADC1->DR; DMA1_Channel1->CMAR = (uint32_t)adc; DMA1_Channel1->CNDTR = 5;
    DMA1_Channel1->CCR = DMA_CCR_MINC | DMA_CCR_CIRC | DMA_CCR_PSIZE_0 | DMA_CCR_MSIZE_0 | DMA_CCR_EN;
    ADC1->CR = ADC_CR_ADVREGEN; delay_us(25);
    ADC1->CFGR2 = ADC_CFGR2_CKMODE_0;                        /* PCLK / 2 = 32 MHz */
    ADC1->CR |= ADC_CR_ADCAL; while (ADC1->CR & ADC_CR_ADCAL) { }
    delay_us(2); ADC1->ISR = ADC_ISR_ADRDY; ADC1->CR |= ADC_CR_ADEN; while (!(ADC1->ISR & ADC_ISR_ADRDY)) { }
    ADC1->CFGR1 = ADC_CFGR1_CONT | ADC_CFGR1_DMACFG | ADC_CFGR1_DMAEN | ADC_CFGR1_OVRMOD;
    ADC1->SMPR = 7;                                          /* 160.5 cycles */
    ADC1->CHSELR = 0x1F; while (!(ADC1->ISR & ADC_ISR_CCRDY)) { }
    ADC1->CR |= ADC_CR_ADSTART; delay_us(200);
}
static uint32_t div_mv(uint16_t a) { return (uint32_t)a * VDDA_MV / 4095u * 112u / 12u; }         /* 100k / 12k */
static uint32_t isense(uint16_t a) { return (uint32_t)a * VDDA_MV / 4095u * 1000u / 252u; }        /* 6 mOhm x 42 V/V */
uint32_t board_vsys_mv(void) { return div_mv(adc[2]); }
uint32_t board_vbus_mv(uint8_t p) { return div_mv(p == PORT_A ? adc[3] : adc[4]); }

/* ---------------------------------------------------------------- I2C1 + TCPP03-M20 */
#define TCPP_NORMAL 0x10u
static uint8_t tc_reg[2] = { TCPP_NORMAL, TCPP_NORMAL | 0x08u }, tc_sent[2] = { 0xFF, 0xFF }; static bool tc_up[2]; static uint32_t tc_t[2];
static bool i2c_wait(uint32_t f) { uint32_t t = pd_hw_now(); while (!(I2C1->ISR & f)) if ((I2C1->ISR & I2C_ISR_NACKF) || pd_hw_now() - t > 500) { I2C1->ICR = I2C_ICR_NACKCF | I2C_ICR_STOPCF; I2C1->CR1 = 0; __NOP(); __NOP(); __NOP(); I2C1->CR1 = I2C_CR1_PE; return false; } return true; }
static bool tcpp_write(uint8_t p, uint8_t v) {
    I2C1->CR2 = (0x68u | (uint32_t)p << 1) | 2u << I2C_CR2_NBYTES_Pos | I2C_CR2_AUTOEND | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_TXIS)) return false;
    I2C1->TXDR = 0; if (!i2c_wait(I2C_ISR_TXIS)) return false;
    I2C1->TXDR = v; if (!i2c_wait(I2C_ISR_STOPF)) return false;
    I2C1->ICR = I2C_ICR_STOPCF; return true;
}
static int tcpp_read(uint8_t p, uint8_t reg) {
    I2C1->CR2 = (0x68u | (uint32_t)p << 1) | 1u << I2C_CR2_NBYTES_Pos | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_TXIS)) return -1;
    I2C1->TXDR = reg; if (!i2c_wait(I2C_ISR_TC)) return -1;
    I2C1->CR2 = (0x68u | (uint32_t)p << 1) | I2C_CR2_RD_WRN | 1u << I2C_CR2_NBYTES_Pos | I2C_CR2_AUTOEND | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_RXNE)) return -1;
    int v = (int)I2C1->RXDR; if (!i2c_wait(I2C_ISR_STOPF)) return -1;
    I2C1->ICR = I2C_ICR_STOPCF; return v;
}
static void tcpp_sync(uint8_t p) {                            /* (re)start after a fault and push changes */
    if (!tc_up[p]) { if (pd_hw_now() - tc_t[p] < 500000u) return; set(p ? P_EN2 : P_EN1, true); delay_us(200); tc_up[p] = true; tc_sent[p] = 0xFF; }
    if (tc_sent[p] != tc_reg[p] && tcpp_write(p, tc_reg[p])) tc_sent[p] = tc_reg[p];
}
static void tcpp_set(uint8_t p, uint8_t mask, uint8_t v) { tc_reg[p] = (uint8_t)((tc_reg[p] & ~mask) | v); tcpp_sync(p); }
void board_gate(uint8_t p, bool on) { if (p == PORT_A) tcpp_set(p, 0x08, on ? 0 : 0x08); else tcpp_set(p, 0x04, on ? 0x04 : 0); }
void board_discharge(uint8_t p, bool on) { tcpp_set(p, 0x40, on ? 0x40 : 0); }
void board_vconn(uint8_t p, uint8_t cc) {
    UCPD_TypeDef *u = p ? UCPD2 : UCPD1;                      /* free the VCONN wire from the PHY pull-up */
    __disable_irq();
    u->CR = (u->CR & ~(UCPD_CR_CCENABLE | UCPD_CR_TXSEND | UCPD_CR_TXHRST)) | (cc == 0 ? 3u : cc == 1 ? 2u : 1u) << UCPD_CR_CCENABLE_Pos;
    __enable_irq();
    tcpp_set(p, 0x03, cc);
}
uint32_t board_ibus_ma(uint8_t p) { return tc_up[p] ? isense(adc[p == PORT_A ? 0 : 1]) : 0; }
bool board_fault(uint8_t p) {
    tcpp_sync(p);
    if (!tc_up[p] || get(p ? P_FLG2 : P_FLG1)) return false;
    int f = tcpp_read(p, 2); if (f < 0 || !(f & 0x1F)) return false;
    set(p ? P_EN2 : P_EN1, false); tc_up[p] = false; tc_t[p] = pd_hw_now();
    tc_reg[p] = p ? TCPP_NORMAL | 0x08 : TCPP_NORMAL; return true;
}
/* ---------------------------------------------------------------- simple outputs */
void board_src5v(bool on) { set(P_SRC5V, on); }
void board_snk5v_off(bool off) { if (off) out(P_SNKOFF, true); else mode(P_SNKOFF, M_AN); }  /* Hi-Z = path enabled */
void board_hub_attach(bool on) { set(P_HUB_VBUS, on); }
void board_mux(uint8_t cc) { set(P_MUX_SEL, cc == 1); set(P_MUX_OE, cc == 0); }
void board_ds_current(bool a, bool b, bool c) { set(P_DS_CHG, a); set(P_C1_HI, a && b); set(P_C2_HI, a && c); }
void board_leds(bool a, bool b, bool c) { set(P_LED_PD, a); set(P_LED_HOST, b); set(P_LED_FLT, c || !get(P_EFUSE_FLT)); }

/* ---------------------------------------------------------------- UCPD PHY */
static struct phy { uint8_t tx[30], txn, txi, rx[34], rxi, rxsop; bool busy; uint8_t pull; } phy[2];
static pd_port_t *const port[2] = { &portA, &portB };
static UCPD_TypeDef *ucpd(uint8_t p) { return p ? UCPD2 : UCPD1; }
#define K1 0x18u
#define K2 0x11u
#define K3 0x06u
static void ucpd_init(uint8_t p) {
    UCPD_TypeDef *u = ucpd(p);
    /* HSI16 / 2 = 8 MHz; half-bit clock / 14; same timing constants as ST's reference driver */
    u->CFG1 = 13u << UCPD_CFG1_HBITCLKDIV_Pos | 16u << UCPD_CFG1_IFRGAP_Pos | 7u << UCPD_CFG1_TRANSWIN_Pos | 1u << UCPD_CFG1_PSC_UCPDCLK_Pos | (1u | 2u | 8u) << UCPD_CFG1_RXORDSETEN_Pos;
    u->CFG1 |= UCPD_CFG1_UCPDEN;
    u->CR = 3u << UCPD_CR_CCENABLE_Pos | UCPD_CR_ANAMODE;    /* sink, Rd on both CC */
    u->IMR = UCPD_IMR_RXNEIE | UCPD_IMR_RXORDDETIE | UCPD_IMR_RXHRSTDETIE | UCPD_IMR_RXOVRIE | UCPD_IMR_RXMSGENDIE | UCPD_IMR_TXISIE | UCPD_IMR_TXMSGDISCIE | UCPD_IMR_TXMSGSENTIE | UCPD_IMR_TXMSGABTIE | UCPD_IMR_TXUNDIE | UCPD_IMR_HRSTDISCIE | UCPD_IMR_HRSTSENTIE;
}
void pd_hw_pull(pd_port_t *p, uint8_t k) {
    UCPD_TypeDef *u = ucpd(p->id); __disable_irq(); uint32_t c = u->CR & ~(UCPD_CR_ANAMODE | UCPD_CR_ANASUBMODE | UCPD_CR_TXSEND | UCPD_CR_TXHRST);
    phy[p->id].pull = k;
    if (k == PULL_RD) c |= UCPD_CR_ANAMODE; else if (k == PULL_RP_1A5) c |= 2u << UCPD_CR_ANASUBMODE_Pos; else if (k == PULL_RP_3A0) c |= 3u << UCPD_CR_ANASUBMODE_Pos;
    u->CR = c; __enable_irq();   /* TXSEND/TXHRST: writing 0 has no effect */
}
void pd_hw_polarity(pd_port_t *p, uint8_t cc, bool on) {
    UCPD_TypeDef *u = ucpd(p->id); __disable_irq();
    uint32_t c = u->CR & ~(UCPD_CR_PHYCCSEL | UCPD_CR_PHYRXEN | UCPD_CR_TXSEND | UCPD_CR_TXHRST); if (cc == 2) c |= UCPD_CR_PHYCCSEL; if (on) c |= UCPD_CR_PHYRXEN; u->CR = c; __enable_irq();
}
void pd_hw_cc(pd_port_t *p, uint8_t *a, uint8_t *b) {
    static const uint8_t snk[4] = { CC_OPEN, CC_RP_DEF, CC_RP_1A5, CC_RP_3A0 }, src[4] = { CC_RA, CC_RD, CC_OPEN, CC_OPEN };
    uint32_t s = ucpd(p->id)->SR; const uint8_t *m = phy[p->id].pull == PULL_RD ? snk : src;
    if (phy[p->id].pull == PULL_OPEN) { *a = *b = CC_OPEN; return; }
    *a = m[s >> UCPD_SR_TYPEC_VSTATE_CC1_Pos & 3]; *b = m[s >> UCPD_SR_TYPEC_VSTATE_CC2_Pos & 3];
}
void pd_hw_tx(pd_port_t *p, uint8_t sop, const uint8_t *d, uint8_t len) {
    struct phy *h = &phy[p->id]; UCPD_TypeDef *u = ucpd(p->id); uint32_t m = __get_PRIMASK(); __disable_irq();
    if (!h->busy) {                                          /* a busy PHY loses the frame; the retry timer recovers */
        memcpy(h->tx, d, len); h->txn = len; h->txi = 0; h->busy = true;
        u->TX_ORDSET = sop == SOP ? K1 | K1 << 5 | K1 << 10 | K2 << 15 : K1 | K1 << 5 | K3 << 10 | K3 << 15;
        u->TX_PAYSZ = len; u->CR = (u->CR & ~UCPD_CR_TXMODE) | UCPD_CR_TXSEND;
    }
    __set_PRIMASK(m);
}
void pd_hw_tx_hard_reset(pd_port_t *p) { UCPD_TypeDef *u = ucpd(p->id); __disable_irq(); u->CR |= UCPD_CR_TXHRST; phy[p->id].busy = false; __enable_irq(); }
static void ucpd_irq(uint8_t p) {
    UCPD_TypeDef *u = ucpd(p); struct phy *h = &phy[p]; uint32_t s = u->SR;
    if (s & UCPD_SR_TXIS) u->TXDR = h->txi < h->txn ? h->tx[h->txi++] : 0;
    if (s & (UCPD_SR_TXMSGDISC | UCPD_SR_TXMSGSENT | UCPD_SR_TXMSGABT | UCPD_SR_TXUND)) { u->ICR = UCPD_ICR_TXMSGDISCCF | UCPD_ICR_TXMSGSENTCF | UCPD_ICR_TXMSGABTCF | UCPD_ICR_TXUNDCF; h->busy = false; }
    if (s & (UCPD_SR_HRSTDISC | UCPD_SR_HRSTSENT)) u->ICR = UCPD_ICR_HRSTDISCCF | UCPD_ICR_HRSTSENTCF;
    if (s & UCPD_SR_RXORDDET) { u->ICR = UCPD_ICR_RXORDDETCF; h->rxi = 0; h->rxsop = u->RX_ORDSET & 7; }
    if (s & UCPD_SR_RXNE) { uint8_t b = (uint8_t)u->RXDR; if (h->rxi < sizeof h->rx) h->rx[h->rxi++] = b; }
    if (s & UCPD_SR_RXOVR) { u->ICR = UCPD_ICR_RXOVRCF; h->rxi = 0; }
    if (s & UCPD_SR_RXHRSTDET) { u->ICR = UCPD_ICR_RXHRSTDETCF; pd_rx_hard_reset(port[p]); }
    if (s & UCPD_SR_RXMSGEND) {
        u->ICR = UCPD_ICR_RXMSGENDCF; uint32_t n = u->RX_PAYSZ & 0x3FF;
        if (!(s & UCPD_SR_RXERR) && n <= 30 && h->rxi >= n && n >= 2) pd_rx_frame(port[p], h->rxsop, h->rx, (uint8_t)n);
        h->rxi = 0;
    }
}
void USB_UCPD1_2_IRQHandler(void) { ucpd_irq(0); ucpd_irq(1); }

/* ---------------------------------------------------------------- status line on PB8, 115200 8N1 */
static char log_b[64]; static uint8_t log_i, log_n;
static void num(uint32_t v, int d) { for (int i = d - 1; i >= 0; i--) { log_b[log_n + i] = (char)('0' + v % 10); v /= 10; } log_n = (uint8_t)(log_n + d); log_b[log_n++] = ' '; }
static void log_poll(void) {
    static uint32_t t;
    if (log_i < log_n) { if (USART3->ISR & USART_ISR_TXE_TXFNF) USART3->TDR = (uint8_t)log_b[log_i++]; return; }
    if (pd_hw_now() - t < 500000u) return;
    t = pd_hw_now(); log_n = log_i = 0;
    num(portA.pe, 2); num(hub.a_mv, 5); num(hub.a_ma, 4); num(board_ibus_ma(0), 4); num(portB.pe, 2); num((uint32_t)(portB.src << 1 | portB.dfp), 1);
    num(portB.mv, 5); num(portB.ma, 4); num(board_ibus_ma(1), 4); num(board_vsys_mv(), 5); num(board_vbus_mv(1), 5); log_b[log_n++] = '\r'; log_b[log_n++] = '\n';
}
int main(void) {
    FLASH->ACR = (FLASH->ACR & ~FLASH_ACR_LATENCY) | 2u; while ((FLASH->ACR & FLASH_ACR_LATENCY) != 2u) { }
    RCC->PLLCFGR = RCC_PLLCFGR_PLLSRC_HSI | 8u << RCC_PLLCFGR_PLLN_Pos | 1u << RCC_PLLCFGR_PLLR_Pos | RCC_PLLCFGR_PLLREN;  /* 16 x 8 / 2 = 64 MHz */
    RCC->CR |= RCC_CR_PLLON; while (!(RCC->CR & RCC_CR_PLLRDY)) { }
    RCC->CFGR = 2u; while ((RCC->CFGR & RCC_CFGR_SWS) != 2u << RCC_CFGR_SWS_Pos) { }
    RCC->IOPENR = 0x2F; RCC->AHBENR |= RCC_AHBENR_DMA1EN;
    RCC->APBENR1 |= RCC_APBENR1_TIM2EN | RCC_APBENR1_I2C1EN | RCC_APBENR1_UCPD1EN | RCC_APBENR1_UCPD2EN | RCC_APBENR1_USART3EN | RCC_APBENR1_PWREN;
    RCC->APBENR2 |= RCC_APBENR2_ADCEN | RCC_APBENR2_SYSCFGEN; RCC->CCIPR |= 2u << RCC_CCIPR_I2C1SEL_Pos;   /* HSI16 */
    TIM2->PSC = 63; TIM2->EGR = TIM_EGR_UG; TIM2->CR1 = TIM_CR1_CEN;
    /* safe states first */
    out(P_SRC5V, false); board_snk5v_off(false); out(P_HUB_VBUS, false); out(P_MUX_SEL, false); out(P_MUX_OE, true);
    out(P_C1_HI, false); out(P_C2_HI, false); out(P_DS_CHG, false); out(P_LED_PD, false); out(P_LED_HOST, false); out(P_LED_FLT, false);
    gp(P_HUB_RST)->OTYPER |= 1u << 13; out(P_HUB_RST, true); mode(P_FLG1, M_IN); mode(P_FLG2, M_IN); mode(P_EFUSE_FLT, M_IN);
    gp(PIN(B, 6))->OTYPER |= 3u << 6; af(PIN(B, 6), 6); af(PIN(B, 7), 6); af(PIN(B, 8), 4);
    I2C1->TIMINGR = 0x10320309u; I2C1->CR1 = I2C_CR1_PE;     /* 400 kHz from 16 MHz */
    USART3->BRR = 64000000u / 115200u; USART3->CR1 = USART_CR1_FIFOEN | USART_CR1_TE | USART_CR1_UE;
    adc_init(); ucpd_init(0); ucpd_init(1);
    hub_init();                                              /* pulls Rd on both ports, engine reset */
    out(P_EN1, false); out(P_EN2, false); tc_t[0] = tc_t[1] = pd_hw_now() - 1000000u;
    tcpp_sync(0); tcpp_sync(1);
    SYSCFG->CFGR1 |= SYSCFG_CFGR1_UCPD1_STROBE | SYSCFG_CFGR1_UCPD2_STROBE;  /* hand CC control to UCPD */
    NVIC_SetPriority(USB_UCPD1_2_IRQn, 0); NVIC_EnableIRQ(USB_UCPD1_2_IRQn);
    IWDG->KR = 0xCCCC; IWDG->KR = 0x5555; IWDG->PR = 3; IWDG->RLR = 1000; IWDG->KR = 0xAAAA;   /* about 1 s */
    for (;;) { hub_poll(); log_poll(); IWDG->KR = 0xAAAA; }
}

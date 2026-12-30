/* STM32G0B1CBT6 and TCPP03-M20 access. UCPD1 is the laptop port, UCPD2 the charger port. */
#include "hal.h"
#include "hw.h"
#include "prl.h"
#include "stm32g0xx.h"

enum {
    /* Port A */
    PIN_TCPP03_EN = 5, PIN_TCPP03_FLG = 6, PIN_CHG_DB = 7,
    /* Port B */
    PIN_HUB_VBUS_DET = 2, PIN_I2C_SCL = 6, PIN_I2C_SDA = 7, PIN_LED = 8, PIN_BUTTON = 9, PIN_MUX_SEL = 10, PIN_P1_PRTCTL = 11,
};
enum { INPUT, OUTPUT, ALTERNATE, ANALOG };

enum { SYSTEM_MEMORY = 0x1FFF0000, DMAMUX_ADC = 5, I2C_TIMEOUT_US = 300, HARD_RESET_TIMEOUT_US = 5000 };

enum { TCPP03_ADDRESS = 0x34, TCPP03_CONTROL = 0, TCPP03_FLAGS = 2 };
enum { TCPP03_VCONN1 = 0x01, TCPP03_VCONN2 = 0x02, TCPP03_GATE = 0x04, TCPP03_IDLE = 0x18, TCPP03_DISCHARGE = 0x40 };
enum { TCPP03_VCONN_OCP = 0x01, TCPP03_VBUS_FAULTS = 0x0E };

/* ADC sequence: charger voltage, laptop voltage, laptop current, hub current from charger, hub current from laptop. */
enum { ADC_VCHG, ADC_VUP, ADC_IANA, ADC_ICHG, ADC_IUP, ADC_CHANNELS };
enum { SUPPLY_MV = 3320, VBUS_DIVIDER = 11, IANA_MV_PER_A = 210, ICHG_MV_PER_A = 173, IUP_MV_PER_A = 200 };

static UCPD_TypeDef *const ucpd[PORTS] = {UCPD1, UCPD2};
static const uint32_t strobe[PORTS] = {SYSCFG_CFGR1_UCPD1_STROBE, SYSCFG_CFGR1_UCPD2_STROBE};

static struct {
    uint8_t tx[30], rx[30];
    uint8_t tx_len, tx_pos, rx_pos, rx_sop;
    volatile bool transmitting;
} phy[PORTS];

static volatile uint16_t adc[ADC_CHANNELS];
static volatile uint32_t milliseconds;
static uint8_t tcpp03_word;

/* ---- Time ---- */

void SysTick_Handler(void) { milliseconds++; }
uint32_t hal_ms(void) { return milliseconds; }
uint32_t hal_us(void) { return TIM2->CNT; }
void hal_wait(void) { }

uint32_t hal_lock(void)
{
    uint32_t s = __get_PRIMASK();
    __disable_irq();
    return s;
}

void hal_unlock(uint32_t s) { __set_PRIMASK(s); }

static void delay_us(uint32_t us)
{
    for (uint32_t t = hal_us(); hal_us() - t < us;)
        ;
}

/* ---- Pins ---- */

static void pin(GPIO_TypeDef *port, int n, int mode, bool open_drain, bool pull_up)
{
    port->PUPDR = (port->PUPDR & ~(3u << 2 * n)) | (uint32_t)pull_up << 2 * n;
    port->OTYPER = (port->OTYPER & ~(1u << n)) | (uint32_t)open_drain << n;
    port->MODER = (port->MODER & ~(3u << 2 * n)) | (uint32_t)mode << 2 * n;
}

static void set(GPIO_TypeDef *port, int n, bool on) { port->BSRR = 1u << (on ? n : n + 16); }

void hal_mux_cc1(bool cc1) { set(GPIOB, PIN_MUX_SEL, cc1); }
void hal_hub_vbus_det(bool on) { set(GPIOB, PIN_HUB_VBUS_DET, on); }
void hal_led(bool on) { set(GPIOB, PIN_LED, on); }
void hal_ports_off(unsigned mask) { GPIOB->BSRR = (0xF ^ mask) << PIN_P1_PRTCTL | mask << (PIN_P1_PRTCTL + 16); }

/* ---- UCPD ---- */

static void modify_cr(int port, uint32_t mask, uint32_t value)
{
    uint32_t s = hal_lock();
    ucpd[port]->CR = (ucpd[port]->CR & ~mask) | value;
    SYSCFG->CFGR1 |= strobe[port];
    hal_unlock(s);
}

void hal_cc(int port, enum cc_mode mode, int lines)
{
    uint32_t v = mode == CC_OPEN ? 0 : (uint32_t)lines << UCPD_CR_CCENABLE_Pos;
    v |= mode == CC_RP ? UCPD_CR_ANASUBMODE : UCPD_CR_ANAMODE;
    modify_cr(port, UCPD_CR_CCENABLE | UCPD_CR_ANAMODE | UCPD_CR_ANASUBMODE, v);
}

int hal_cc_level(int port, int line)
{
    return ucpd[port]->SR >> (line == 1 ? UCPD_SR_TYPEC_VSTATE_CC1_Pos : UCPD_SR_TYPEC_VSTATE_CC2_Pos) & 3;
}

void hal_phy_line(int port, int line)
{
    modify_cr(port, UCPD_CR_PHYCCSEL | UCPD_CR_PHYRXEN, line ? UCPD_CR_PHYRXEN | (line == 2 ? UCPD_CR_PHYCCSEL : 0) : 0);
}

/* Called with interrupts off or from the interrupt. A frame that is still coming in wins. */
bool hal_tx(int port, int sop, const uint8_t *frame, int len)
{
    enum { SYNC1 = 0x18, SYNC2 = 0x11, SYNC3 = 0x06 };
    static const uint32_t ordered_set[] = {
        [SOP] = SYNC1 | SYNC1 << 5 | SYNC1 << 10 | SYNC2 << 15,
        [SOP1] = SYNC1 | SYNC1 << 5 | SYNC3 << 10 | SYNC3 << 15,
    };
    UCPD_TypeDef *u = ucpd[port];
    if (phy[port].transmitting || u->SR & (UCPD_SR_RXORDDET | UCPD_SR_RXNE | UCPD_SR_RXMSGEND))
        return false;
    for (int i = 0; i < len; i++)
        phy[port].tx[i] = frame[i];
    phy[port].tx_len = len;
    phy[port].tx_pos = 0;
    phy[port].transmitting = true;
    u->TX_ORDSET = ordered_set[sop];
    u->TX_PAYSZ = len;
    u->CR |= UCPD_CR_TXSEND;
    return true;
}

void hal_tx_hard_reset(int port)
{
    UCPD_TypeDef *u = ucpd[port];
    uint32_t s = hal_lock();
    u->ICR = UCPD_ICR_HRSTSENTCF | UCPD_ICR_HRSTDISCCF;
    u->CR |= UCPD_CR_TXHRST;
    hal_unlock(s);
    for (uint32_t t = hal_us(); !(u->SR & (UCPD_SR_HRSTSENT | UCPD_SR_HRSTDISC)) && hal_us() - t < HARD_RESET_TIMEOUT_US;)
        ;
    phy[port].transmitting = false;
}

static void tx_end(int port, bool sent)
{
    phy[port].transmitting = false;
    prl_on_tx_end(port, sent);
}

static void ucpd_interrupt(int port)
{
    UCPD_TypeDef *u = ucpd[port];
    uint32_t sr = u->SR;
    const uint32_t tx_failed = UCPD_SR_TXMSGDISC | UCPD_SR_TXMSGABT | UCPD_SR_TXUND;

    if (sr & UCPD_SR_TXIS && phy[port].transmitting)
        u->TXDR = phy[port].tx_pos < phy[port].tx_len ? phy[port].tx[phy[port].tx_pos++] : 0;
    if (sr & UCPD_SR_TXMSGSENT) {
        u->ICR = UCPD_ICR_TXMSGSENTCF;
        tx_end(port, true);
    }
    if (sr & tx_failed) {
        u->ICR = tx_failed;
        tx_end(port, false);
    }
    if (sr & UCPD_SR_RXORDDET) {
        u->ICR = UCPD_ICR_RXORDDETCF;
        phy[port].rx_sop = u->RX_ORDSET & UCPD_RX_ORDSET_RXORDSET;
        phy[port].rx_pos = 0;
    }
    if (sr & UCPD_SR_RXNE) {
        uint8_t byte = u->RXDR;
        if (phy[port].rx_pos < sizeof phy[port].rx)
            phy[port].rx[phy[port].rx_pos] = byte;
        phy[port].rx_pos++;
    }
    if (sr & UCPD_SR_RXOVR)
        u->ICR = UCPD_ICR_RXOVRCF;
    if (sr & UCPD_SR_RXMSGEND) {
        u->ICR = UCPD_ICR_RXMSGENDCF;
        if (!(sr & UCPD_SR_RXERR) && phy[port].rx_sop <= SOP1 && phy[port].rx_pos <= sizeof phy[port].rx)
            prl_on_frame(port, phy[port].rx_sop, phy[port].rx, phy[port].rx_pos);
    }
    if (sr & UCPD_SR_RXHRSTDET) {
        u->ICR = UCPD_ICR_RXHRSTDETCF;
        prl_on_hard_reset(port);
    }
}

void USB_UCPD1_2_IRQHandler(void)
{
    ucpd_interrupt(LAPTOP);
    ucpd_interrupt(CHARGER);
}

static void ucpd_init(int port)
{
    enum { HALF_BIT = 0x0D, FRAME_GAP = 0x10, TRANSITION_WINDOW = 7, DIVIDE_BY_2 = 1, SOP_SOP1_HARD_RESET = 0x0B };
    UCPD_TypeDef *u = ucpd[port];
    u->CFG1 = HALF_BIT << UCPD_CFG1_HBITCLKDIV_Pos | FRAME_GAP << UCPD_CFG1_IFRGAP_Pos | TRANSITION_WINDOW << UCPD_CFG1_TRANSWIN_Pos |
              DIVIDE_BY_2 << UCPD_CFG1_PSC_UCPDCLK_Pos | SOP_SOP1_HARD_RESET << UCPD_CFG1_RXORDSETEN_Pos;
    u->CFG1 |= UCPD_CFG1_UCPDEN;
    u->IMR = UCPD_IMR_TXISIE | UCPD_IMR_TXMSGDISCIE | UCPD_IMR_TXMSGSENTIE | UCPD_IMR_TXMSGABTIE | UCPD_IMR_TXUNDIE | UCPD_IMR_RXNEIE |
             UCPD_IMR_RXORDDETIE | UCPD_IMR_RXHRSTDETIE | UCPD_IMR_RXOVRIE | UCPD_IMR_RXMSGENDIE;
    hal_cc(port, CC_RD, 3);
}

/* ---- TCPP03 over I2C ---- */

static bool i2c_wait(uint32_t flag)
{
    for (uint32_t t = hal_us(); hal_us() - t < I2C_TIMEOUT_US;) {
        if (I2C1->ISR & I2C_ISR_NACKF)
            break;
        if (I2C1->ISR & flag)
            return true;
    }
    I2C1->CR1 &= ~I2C_CR1_PE;
    (void)I2C1->CR1;
    delay_us(5);
    I2C1->CR1 |= I2C_CR1_PE;
    return false;
}

static bool tcpp03_write(uint8_t value)
{
    I2C1->CR2 = TCPP03_ADDRESS << 1 | 2 << I2C_CR2_NBYTES_Pos | I2C_CR2_AUTOEND | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_TXIS))
        return false;
    I2C1->TXDR = TCPP03_CONTROL;
    if (!i2c_wait(I2C_ISR_TXIS))
        return false;
    I2C1->TXDR = value;
    if (!i2c_wait(I2C_ISR_STOPF))
        return false;
    I2C1->ICR = I2C_ICR_STOPCF;
    return true;
}

static int tcpp03_read(uint8_t reg)
{
    I2C1->CR2 = TCPP03_ADDRESS << 1 | 1 << I2C_CR2_NBYTES_Pos | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_TXIS))
        return -1;
    I2C1->TXDR = reg;
    if (!i2c_wait(I2C_ISR_TC))
        return -1;
    I2C1->CR2 = TCPP03_ADDRESS << 1 | I2C_CR2_RD_WRN | 1 << I2C_CR2_NBYTES_Pos | I2C_CR2_AUTOEND | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_RXNE))
        return -1;
    int value = I2C1->RXDR;
    if (!i2c_wait(I2C_ISR_STOPF))
        return -1;
    I2C1->ICR = I2C_ICR_STOPCF;
    return value;
}

void hal_laptop_power(bool gate, int vconn_line, bool discharge)
{
    uint8_t word = TCPP03_IDLE | (gate ? TCPP03_GATE : 0) | (discharge ? TCPP03_DISCHARGE : 0);
    word |= vconn_line == 1 ? TCPP03_VCONN1 : vconn_line == 2 ? TCPP03_VCONN2 : 0;
    if (word == tcpp03_word)
        return;
    for (int tries = 0; tries < 3; tries++) {
        if (tcpp03_write(word)) {
            tcpp03_word = word;
            return;
        }
    }
    tcpp03_word = 0;
    if (!gate) {
        /* Without I2C the enable pin still opens the gate and VCONN. */
        set(GPIOA, PIN_TCPP03_EN, false);
        delay_us(1000);
        set(GPIOA, PIN_TCPP03_EN, true);
    }
}

int hal_laptop_fault(void)
{
    if (GPIOA->IDR & 1 << PIN_TCPP03_FLG)
        return 0;
    int flags = tcpp03_read(TCPP03_FLAGS);
    if (flags < 0)
        return 0;
    return (flags & TCPP03_VBUS_FAULTS ? FAULT_VBUS : 0) | (flags & TCPP03_VCONN_OCP ? FAULT_VCONN : 0);
}

/* ---- Measurements ---- */

static int adc_mv(int channel) { return adc[channel] * SUPPLY_MV / 4096; }
int hal_vbus_mv(int port) { return adc_mv(port == CHARGER ? ADC_VCHG : ADC_VUP) * VBUS_DIVIDER; }
int hal_hub_ma(int port) { return port == CHARGER ? adc_mv(ADC_ICHG) * 1000 / ICHG_MV_PER_A : adc_mv(ADC_IUP) * 1000 / IUP_MV_PER_A; }
int hal_laptop_ma(void) { return adc_mv(ADC_IANA) * 1000 / IANA_MV_PER_A; }

static void adc_init(void)
{
    ADC1->CFGR2 = ADC_CFGR2_CKMODE_1;
    ADC1->CR = ADC_CR_ADVREGEN;
    delay_us(30);
    ADC1->CR |= ADC_CR_ADCAL;
    while (ADC1->CR & ADC_CR_ADCAL)
        ;
    delay_us(5);
    ADC1->ISR = ADC_ISR_ADRDY;
    ADC1->CR |= ADC_CR_ADEN;
    while (!(ADC1->ISR & ADC_ISR_ADRDY))
        ;
    ADC1->SMPR = ADC_SMPR_SMP1;
    ADC1->CFGR1 = ADC_CFGR1_CONT | ADC_CFGR1_DMACFG | ADC_CFGR1_DMAEN | ADC_CFGR1_OVRMOD;
    ADC1->CHSELR = (1 << ADC_CHANNELS) - 1;
    while (!(ADC1->ISR & ADC_ISR_CCRDY))
        ;
    DMAMUX1_Channel0->CCR = DMAMUX_ADC;
    DMA1_Channel1->CPAR = (uint32_t)&ADC1->DR;
    DMA1_Channel1->CMAR = (uint32_t)adc;
    DMA1_Channel1->CNDTR = ADC_CHANNELS;
    DMA1_Channel1->CCR = DMA_CCR_MSIZE_0 | DMA_CCR_PSIZE_0 | DMA_CCR_MINC | DMA_CCR_CIRC | DMA_CCR_EN;
    ADC1->CR |= ADC_CR_ADSTART;
    delay_us(500);
}

/* ---- Start-up ---- */

void hw_enter_dfu_if_requested(void)
{
    RCC->IOPENR |= RCC_IOPENR_GPIOBEN;
    (void)RCC->IOPENR;
    pin(GPIOB, PIN_BUTTON, INPUT, false, true);
    for (volatile int i = 0; i < 2000; i++)
        ;
    if (GPIOB->IDR & 1 << PIN_BUTTON)
        return;
    pin(GPIOB, PIN_BUTTON, ANALOG, false, false);
    RCC->APBENR2 |= RCC_APBENR2_SYSCFGEN;
    (void)RCC->APBENR2;
    SYSCFG->CFGR1 = (SYSCFG->CFGR1 & ~SYSCFG_CFGR1_MEM_MODE) | SYSCFG_CFGR1_MEM_MODE_0;
    SCB->VTOR = 0;
    const uint32_t *boot = (const uint32_t *)SYSTEM_MEMORY;
    uint32_t stack = boot[0], entry = boot[1];
    __asm volatile("msr msp, %0\n bx %1" : : "r"(stack), "r"(entry));
    __builtin_unreachable();
}

static void clock_init(void)
{
    FLASH->ACR = FLASH_ACR_LATENCY_1 | FLASH_ACR_PRFTEN | FLASH_ACR_ICEN;
    while ((FLASH->ACR & FLASH_ACR_LATENCY) != FLASH_ACR_LATENCY_1)
        ;
    /* 16 MHz * 8 / 2 = 64 MHz */
    RCC->PLLCFGR = RCC_PLLCFGR_PLLSRC_HSI | 8 << RCC_PLLCFGR_PLLN_Pos | 1 << RCC_PLLCFGR_PLLR_Pos | RCC_PLLCFGR_PLLREN;
    RCC->CR |= RCC_CR_PLLON;
    while (!(RCC->CR & RCC_CR_PLLRDY))
        ;
    RCC->CFGR = RCC_CFGR_SW_1;
    while ((RCC->CFGR & RCC_CFGR_SWS) != RCC_CFGR_SWS_1)
        ;
}

void hw_feed_watchdog(void) { IWDG->KR = 0xAAAA; }

void hw_init(void)
{
    clock_init();
    RCC->IOPENR |= RCC_IOPENR_GPIOAEN | RCC_IOPENR_GPIOBEN | RCC_IOPENR_GPIODEN;
    RCC->AHBENR |= RCC_AHBENR_DMA1EN;
    RCC->CCIPR = (RCC->CCIPR & ~RCC_CCIPR_I2C1SEL) | RCC_CCIPR_I2C1SEL_1;
    RCC->APBENR1 |= RCC_APBENR1_TIM2EN | RCC_APBENR1_I2C1EN | RCC_APBENR1_UCPD1EN | RCC_APBENR1_UCPD2EN;
    RCC->APBENR2 |= RCC_APBENR2_SYSCFGEN | RCC_APBENR2_ADCEN;
    (void)RCC->APBENR2;

    TIM2->PSC = 64 - 1;
    TIM2->EGR = TIM_EGR_UG;
    TIM2->CR1 = TIM_CR1_CEN;
    SysTick_Config(64000);

    hal_hub_vbus_det(false);
    hal_ports_off(0);
    for (int i = 0; i < 4; i++)
        pin(GPIOB, PIN_P1_PRTCTL + i, OUTPUT, true, false);
    pin(GPIOB, PIN_HUB_VBUS_DET, OUTPUT, false, false);
    pin(GPIOB, PIN_MUX_SEL, OUTPUT, false, false);
    pin(GPIOB, PIN_LED, OUTPUT, false, false);
    pin(GPIOA, PIN_TCPP03_FLG, INPUT, false, true);
    pin(GPIOA, PIN_CHG_DB, OUTPUT, false, false);
    pin(GPIOA, PIN_TCPP03_EN, OUTPUT, false, false);
    GPIOB->AFR[0] |= 6 << 4 * PIN_I2C_SCL | 6 << 4 * PIN_I2C_SDA;
    pin(GPIOB, PIN_I2C_SCL, ALTERNATE, true, false);
    pin(GPIOB, PIN_I2C_SDA, ALTERNATE, true, false);

    /* 400 kHz from the 16 MHz oscillator */
    I2C1->TIMINGR = 1 << I2C_TIMINGR_PRESC_Pos | 3 << I2C_TIMINGR_SCLDEL_Pos | 2 << I2C_TIMINGR_SDADEL_Pos | 3 << I2C_TIMINGR_SCLH_Pos | 9;
    I2C1->CR1 = I2C_CR1_PE;
    adc_init();

    ucpd_init(LAPTOP);
    ucpd_init(CHARGER);
    NVIC_EnableIRQ(USB_UCPD1_2_IRQn);

    /* Our own Rd is on, so the protection chips can release theirs. */
    set(GPIOA, PIN_CHG_DB, true);
    set(GPIOA, PIN_TCPP03_EN, true);
    delay_us(1000);
    hal_laptop_power(false, 0, false);

    /* About 1 s */
    IWDG->KR = 0xCCCC;
    IWDG->KR = 0x5555;
    IWDG->PR = 3;
    IWDG->RLR = 1000;
}

/* USB-C hub power controller, STM32G0B1CB. Board layer and main loop. */
#include "stm32g0xx.h"
#include "hub.h"
#include "ucpd.h"

/* pins, see the schematic */
#define PA_CHG_HI    5
#define PA_MUX_SEL   6
#define PA_HUB_RST   7
#define PB_LED_CHG   0
#define PB_LED_FLT   1
#define PB_PG_5V     2 /* not used by the policy, for debugging */
#define PB_BOOT_BTN  4
#define PB_EFUSE_FLT 5
#define PB_T01_DB    10
#define PB_T01_FLT   11
#define PB_T03_EN    12
#define PB_T03_FLG   13
#define T03_ADDR     0x34u /* 0b0110100, ADD pin low */
#define SYSTEM_ROM   0x1FFF0000u

static hub_t hub;
static uint32_t adc_mv[5];           /* PA0..PA4, filtered pin voltage */

static uint32_t now_us(void) { return TIM2->CNT; }
static void wait_us(uint32_t us) { uint32_t t = now_us(); while (now_us() - t < us) {} }
static void pin_mode(GPIO_TypeDef *g, int p, uint32_t m) { g->MODER = (g->MODER & ~(3u << 2 * p)) | m << 2 * p; }
static void pin_pull_up(GPIO_TypeDef *g, int p) { g->PUPDR = (g->PUPDR & ~(3u << 2 * p)) | 1u << 2 * p; }
static void pin_set(GPIO_TypeDef *g, int p, bool v) { g->BSRR = v ? 1u << p : 1u << (p + 16); }
static bool pin_get(GPIO_TypeDef *g, int p) { return g->IDR >> p & 1; }

/* SW1 held at power-up starts the ROM bootloader (USB DFU through the hub). */
static void rom_bootloader(void)
{
    RCC->APBENR2 |= RCC_APBENR2_SYSCFGEN;
    pin_mode(GPIOB, PB_BOOT_BTN, 3);
    RCC->IOPENR = 0;
    SYSCFG->CFGR1 = (SYSCFG->CFGR1 & ~SYSCFG_CFGR1_MEM_MODE) | SYSCFG_CFGR1_MEM_MODE_0;
    uint32_t sp = *(volatile uint32_t *)SYSTEM_ROM, pc = *(volatile uint32_t *)(SYSTEM_ROM + 4);
    __set_MSP(sp);
    ((void (*)(void))pc)();
    for (;;) {}
}

static void clocks(void)
{
    FLASH->ACR = (FLASH->ACR & ~FLASH_ACR_LATENCY) | 2u | FLASH_ACR_PRFTEN;
    while ((FLASH->ACR & FLASH_ACR_LATENCY) != 2u) {}
    RCC->CR |= RCC_CR_HSION | RCC_CR_HSIKERON;       /* 16 MHz, also the UCPD and I2C clock */
    while (!(RCC->CR & RCC_CR_HSIRDY)) {}
    RCC->PLLCFGR = RCC_PLLCFGR_PLLSRC_1 | (8u << RCC_PLLCFGR_PLLN_Pos)
                 | (1u << RCC_PLLCFGR_PLLR_Pos) | RCC_PLLCFGR_PLLREN;   /* 16 * 8 / 2 = 64 MHz */
    RCC->CR |= RCC_CR_PLLON;
    while (!(RCC->CR & RCC_CR_PLLRDY)) {}
    RCC->CFGR = (RCC->CFGR & ~RCC_CFGR_SW) | RCC_CFGR_SW_1;
    while ((RCC->CFGR & RCC_CFGR_SWS) != RCC_CFGR_SWS_1) {}
    RCC->APBENR1 |= RCC_APBENR1_TIM2EN | RCC_APBENR1_I2C1EN | RCC_APBENR1_PWREN;
    RCC->APBENR2 |= RCC_APBENR2_SYSCFGEN | RCC_APBENR2_ADCEN;
    RCC->CCIPR = (RCC->CCIPR & ~RCC_CCIPR_I2C1SEL) | RCC_CCIPR_I2C1SEL_1;   /* HSI16 */
    TIM2->PSC = 63;
    TIM2->EGR = TIM_EGR_UG;
    TIM2->CR1 = TIM_CR1_CEN;
}

static void pins(void)
{
    /* PA0..PA4 (ADC), PA8/PB15 and PD0/PD2 (CC) stay analog, PA11/PA12 are left to the ROM */
    pin_set(GPIOA, PA_CHG_HI, false);
    pin_set(GPIOA, PA_MUX_SEL, true);
    pin_set(GPIOA, PA_HUB_RST, true);
    GPIOA->OTYPER |= 1u << PA_HUB_RST;                /* shared with the 1.15 V power good */
    pin_mode(GPIOA, PA_CHG_HI, 1);
    pin_mode(GPIOA, PA_MUX_SEL, 1);
    pin_mode(GPIOA, PA_HUB_RST, 1);
    pin_set(GPIOB, PB_T01_DB, false);
    pin_set(GPIOB, PB_T03_EN, false);
    pin_set(GPIOB, PB_LED_CHG, false);
    pin_set(GPIOB, PB_LED_FLT, false);
    static const uint8_t out[] = {PB_T01_DB, PB_T03_EN, PB_LED_CHG, PB_LED_FLT};
    static const uint8_t in[] = {PB_PG_5V, PB_EFUSE_FLT, PB_T01_FLT, PB_T03_FLG};
    for (unsigned i = 0; i < sizeof out; i++) pin_mode(GPIOB, out[i], 1);
    for (unsigned i = 0; i < sizeof in; i++) { pin_pull_up(GPIOB, in[i]); pin_mode(GPIOB, in[i], 0); }
    GPIOB->OTYPER |= 3u << 6;                          /* PB6 SCL, PB7 SDA: AF6 */
    GPIOB->AFR[0] = (GPIOB->AFR[0] & 0x00FFFFFFu) | 0x66000000u;
    pin_mode(GPIOB, 6, 2);
    pin_mode(GPIOB, 7, 2);
    I2C1->TIMINGR = 0x10320309u;                       /* 400 kHz from 16 MHz */
    I2C1->CR1 = I2C_CR1_PE;
}

static bool i2c_wait(uint32_t flag)
{
    uint32_t t = now_us();
    while (!(I2C1->ISR & flag))
        if ((I2C1->ISR & I2C_ISR_NACKF) || now_us() - t > 300) {
            I2C1->CR1 = 0;                             /* resets the state machine */
            (void)I2C1->CR1; (void)I2C1->CR1; (void)I2C1->CR1;
            I2C1->CR1 = I2C_CR1_PE;
            return false;
        }
    return true;
}

static bool t03_write(uint8_t v)
{
    I2C1->ICR = I2C_ICR_STOPCF | I2C_ICR_NACKCF;
    I2C1->CR2 = (T03_ADDR << 1) | (2u << I2C_CR2_NBYTES_Pos) | I2C_CR2_AUTOEND | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_TXIS)) return false;
    I2C1->TXDR = 0;
    if (!i2c_wait(I2C_ISR_TXIS)) return false;
    I2C1->TXDR = v;
    return i2c_wait(I2C_ISR_STOPF);
}

static int t03_read(uint8_t reg)
{
    I2C1->ICR = I2C_ICR_STOPCF | I2C_ICR_NACKCF;
    I2C1->CR2 = (T03_ADDR << 1) | (1u << I2C_CR2_NBYTES_Pos) | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_TXIS)) return -1;
    I2C1->TXDR = reg;
    if (!i2c_wait(I2C_ISR_TC)) return -1;
    I2C1->CR2 = (T03_ADDR << 1) | (1u << I2C_CR2_NBYTES_Pos) | I2C_CR2_RD_WRN | I2C_CR2_AUTOEND | I2C_CR2_START;
    if (!i2c_wait(I2C_ISR_RXNE)) return -1;
    int v = (int)(I2C1->RXDR & 0xFF);
    return i2c_wait(I2C_ISR_STOPF) ? v : -1;
}

static uint8_t t03_reg = 0x18;
static bool t03_ok;

/* TCPP03 control: normal mode, consumer gate off (not fitted) */
void up_switch(bool gate, bool discharge, int vconn_cc)
{
    t03_reg = (uint8_t)(0x18 | (discharge ? 0x40 : 0) | (gate ? 0x04 : 0) | (vconn_cc < 0 ? 0x80 : 1u << vconn_cc));
    pin_set(GPIOB, PB_T03_EN, true);
    t03_ok = false;
    for (int i = 0; i < 3 && !t03_ok; i++) t03_ok = t03_write(t03_reg);
    if (!t03_ok) pin_set(GPIOB, PB_T03_EN, false);  /* disabling it opens the switch */
}

void up_orientation(int cc)
{
    pin_set(GPIOA, PA_HUB_RST, false);
    pin_set(GPIOA, PA_MUX_SEL, cc == 0);
    wait_us(20);                                     /* the RC on RESET_N stretches this */
    pin_set(GPIOA, PA_HUB_RST, true);
}

void chg_cc_connect(bool on) { pin_set(GPIOB, PB_T01_DB, on); }
void c_ports_1a5(bool on) { pin_set(GPIOA, PA_CHG_HI, on); }
void led_charge(bool on) { pin_set(GPIOB, PB_LED_CHG, on); }
void led_fault(bool on) { pin_set(GPIOB, PB_LED_FLT, on); }

/* 200k / 27k dividers; ILM monitors 1.1 kohm at I = 3334 V / R; IANA 42 V/V on 7 mohm */
uint32_t chg_mv(void) { return adc_mv[0] * 227 / 27; }
uint32_t up_mv(void)  { return adc_mv[1] * 227 / 27; }
uint32_t up_ma(void)  { return adc_mv[2] * 1000 / 294; }
uint32_t sys_ma(void) { return adc_mv[3] * 3334 / 1100; }
uint32_t iup_ma(void) { return adc_mv[4] * 3334 / 1100; }

static void adc_init(void)
{
    ADC1->CFGR2 = ADC_CFGR2_CKMODE_1;               /* PCLK / 4 = 16 MHz */
    ADC1->CR = ADC_CR_ADVREGEN;
    wait_us(30);
    ADC1->CR |= ADC_CR_ADCAL;
    while (ADC1->CR & ADC_CR_ADCAL) {}
    wait_us(2);
    ADC1->SMPR = 6;                                  /* 79.5 cycles, 5 us */
    ADC1->CR |= ADC_CR_ADEN;
    while (!(ADC1->ISR & ADC_ISR_ADRDY)) {}
}

/* One conversion per call; reads the result of the previous one. */
static void adc_run(void)
{
    static uint8_t ch, primed;
    if (ADC1->CR & ADC_CR_ADSTART) return;
    if (ADC1->ISR & ADC_ISR_EOC) {
        uint32_t mv = ADC1->DR * 3300u / 4095u;
        if (primed < 5) { adc_mv[ch] = mv; primed++; }
        else adc_mv[ch] = (adc_mv[ch] * 3 + mv + 2) / 4;
        ch = (uint8_t)((ch + 1) % 5);
    }
    ADC1->ISR = ADC_ISR_CCRDY | ADC_ISR_EOC;
    ADC1->CHSELR = 1u << ch;
    while (!(ADC1->ISR & ADC_ISR_CCRDY)) {}
    ADC1->CR |= ADC_CR_ADSTART;
}

int main(void)
{
    RCC->IOPENR |= RCC_IOPENR_GPIOAEN | RCC_IOPENR_GPIOBEN | RCC_IOPENR_GPIODEN;
    (void)RCC->IOPENR;
    pin_pull_up(GPIOB, PB_BOOT_BTN);
    pin_mode(GPIOB, PB_BOOT_BTN, 0);
    for (volatile int i = 0; i < 2000; i++) {}
    if (!pin_get(GPIOB, PB_BOOT_BTN)) rom_bootloader();

    clocks();
    pins();
    adc_init();
    for (int i = 0; i < 40; i++) { adc_run(); wait_us(10); }
    ucpd_init();
    __enable_irq();
    hub_init(&hub, now_us());

    IWDG->KR = 0xCCCC;
    IWDG->KR = 0x5555;
    IWDG->PR = 2;                                    /* 32 kHz / 16, 500 ms */
    IWDG->RLR = 1000;

    uint32_t t_slow = now_us(), t_fault = 0;
    bool fault = false;
    for (;;) {
        phy_event_t e;
        uint32_t now = now_us();
        IWDG->KR = 0xAAAA;
        while (ucpd_event(&e)) {
            if (e.hard_reset) hub_hard_reset(&hub, e.port, now);
            else hub_rx(&hub, e.port, &e.m, now);
        }
        adc_run();
        hub_run(&hub, now);

        if (expired(now, t_slow)) {
            t_slow = now + MS(10);
            bool bad = !pin_get(GPIOB, PB_T01_FLT) || hub.up.fault || !t03_ok;
            if (!t03_ok) up_switch(false, true, -1);
            /* In normal mode FLGn low means a real fault; bits 0..4 of register 2 say which. */
            if (!pin_get(GPIOB, PB_T03_FLG) && t03_ok) {
                int f = t03_read(2);
                if (f < 0 || (f & 0x1F)) bad = true;
            }
            if (!pin_get(GPIOB, PB_EFUSE_FLT)) bad = true;  /* over-current, short or over-temperature */
            if (bad) { fault = true; t_fault = now + MS(5000); hub.up.fault = false; }
            else if (fault && expired(now, t_fault)) fault = false;
            led_fault(fault);
        }
    }
}

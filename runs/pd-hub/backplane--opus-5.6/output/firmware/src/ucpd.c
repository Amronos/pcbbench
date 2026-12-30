/* STM32G0 UCPD driver for both ports. UCPD2 = charger, UCPD1 = laptop. */
#include "stm32g0xx.h"
#include "hub.h"
#include "ucpd.h"

/* ordered sets, five bits per K-code, first code in the low bits */
#define K_SYNC1 0x18u
#define K_SYNC2 0x11u
#define K_SYNC3 0x06u
#define OS_SOP   (K_SYNC1 | K_SYNC1 << 5 | K_SYNC1 << 10 | K_SYNC2 << 15)
#define OS_SOP_P (K_SYNC1 | K_SYNC1 << 5 | K_SYNC3 << 10 | K_SYNC3 << 15)

#define TX_FLAGS (UCPD_ICR_TXMSGSENTCF | UCPD_ICR_TXMSGABTCF | UCPD_ICR_TXMSGDISCCF | UCPD_ICR_TXUNDCF)

typedef struct {
    UCPD_TypeDef *r;
    uint8_t  tx[30], rx[32];
    volatile uint8_t tx_len, tx_pos, rx_pos;
    volatile bool tx_busy, rx_busy;
    uint8_t  rx_sop;
    volatile uint8_t role;         /* bit 0: source, bit 1: DFP; for GoodCRC headers */
} phy_t;

static phy_t ph[2] = {{.r = UCPD2}, {.r = UCPD1}};
#define QN 16u
static phy_event_t q[QN];
static volatile uint8_t qh, qt;

static void push(uint8_t port, const pd_msg_t *m)
{
    uint8_t n = (uint8_t)((qh + 1u) % QN);
    if (n == qt) return;             /* full: the sender will time out and retry */
    q[qh].port = port;
    q[qh].hard_reset = m == 0;
    if (m) q[qh].m = *m;
    qh = n;
}

bool ucpd_event(phy_event_t *e)
{
    if (qt == qh) return false;
    *e = q[qt];
    qt = (uint8_t)((qt + 1u) % QN);
    return true;
}

void ucpd_init(void)
{
    RCC->APBENR1 |= RCC_APBENR1_UCPD1EN | RCC_APBENR1_UCPD2EN;
    (void)RCC->APBENR1;
    for (int i = 0; i < 2; i++) {
        UCPD_TypeDef *r = ph[i].r;
        /* 16 MHz HSI / 2 = 8 MHz; half-bit clock 8 MHz / 14 = 571 kHz */
        r->CFG1 = (13u << UCPD_CFG1_HBITCLKDIV_Pos) | (16u << UCPD_CFG1_IFRGAP_Pos)
                | (7u << UCPD_CFG1_TRANSWIN_Pos) | (1u << UCPD_CFG1_PSC_UCPDCLK_Pos)
                | UCPD_CFG1_RXORDSETEN_0 | UCPD_CFG1_RXORDSETEN_3
                | (i == PORT_UP ? UCPD_CFG1_RXORDSETEN_1 : 0);
        r->CFG1 |= UCPD_CFG1_UCPDEN;
        r->IMR = UCPD_IMR_TXISIE | UCPD_IMR_TXMSGDISCIE | UCPD_IMR_TXMSGSENTIE | UCPD_IMR_TXMSGABTIE
               | UCPD_IMR_TXUNDIE | UCPD_IMR_RXNEIE | UCPD_IMR_RXORDDETIE | UCPD_IMR_RXHRSTDETIE
               | UCPD_IMR_RXOVRIE | UCPD_IMR_RXMSGENDIE | UCPD_IMR_HRSTDISCIE | UCPD_IMR_HRSTSENTIE;
    }
    NVIC_SetPriority(USB_UCPD1_2_IRQn, 0);
    NVIC_EnableIRQ(USB_UCPD1_2_IRQn);
}

void cc_set(int port, cc_mode_t mode)
{
    UCPD_TypeDef *r = ph[port].r;
    uint32_t cr = r->CR & ~(UCPD_CR_CCENABLE | UCPD_CR_ANAMODE | UCPD_CR_ANASUBMODE);
    if (mode == CC_RD) cr |= UCPD_CR_ANAMODE | UCPD_CR_CCENABLE;
    else if (mode == CC_RP) cr |= UCPD_CR_ANASUBMODE | UCPD_CR_CCENABLE;   /* 3 A */
    r->CR = cr;
    SYSCFG->CFGR1 |= port == PORT_UP ? SYSCFG_CFGR1_UCPD1_STROBE : SYSCFG_CFGR1_UCPD2_STROBE;
}

void cc_read(int port, uint8_t v[2])
{
    uint32_t sr = ph[port].r->SR;
    v[0] = (sr >> UCPD_SR_TYPEC_VSTATE_CC1_Pos) & 3;
    v[1] = (sr >> UCPD_SR_TYPEC_VSTATE_CC2_Pos) & 3;
}

void phy_enable(int port, int cc)
{
    phy_t *p = &ph[port];
    NVIC_DisableIRQ(USB_UCPD1_2_IRQn);
    uint32_t cr = p->r->CR & ~(UCPD_CR_PHYRXEN | UCPD_CR_PHYCCSEL);
    if (cc == 1) cr |= UCPD_CR_PHYCCSEL;
    if (cc >= 0) cr |= UCPD_CR_PHYRXEN;
    p->r->CR = cr;
    p->tx_busy = p->rx_busy = false;
    NVIC_EnableIRQ(USB_UCPD1_2_IRQn);
}

/* interrupts for this port must be masked, or we are in the interrupt */
static void start(phy_t *p, uint8_t sop, uint8_t len)
{
    p->tx_len = len;
    p->tx_pos = 0;
    p->tx_busy = true;
    p->r->ICR = TX_FLAGS;
    p->r->CR &= ~UCPD_CR_TXMODE;
    p->r->TX_ORDSET = sop == SOP_P ? OS_SOP_P : OS_SOP;
    p->r->TX_PAYSZ = len;
    p->r->CR |= UCPD_CR_TXSEND;
}

bool phy_send(int port, const pd_msg_t *m)
{
    phy_t *p = &ph[port];
    bool ok = false;
    NVIC_DisableIRQ(USB_UCPD1_2_IRQn);
    if (!p->tx_busy && !p->rx_busy) {
        uint8_t n = (uint8_t)HDR_NDO(m->hdr), k = 0;
        p->tx[k++] = (uint8_t)m->hdr;
        p->tx[k++] = (uint8_t)(m->hdr >> 8);
        for (int i = 0; i < n; i++)
            for (int b = 0; b < 32; b += 8) p->tx[k++] = (uint8_t)(m->obj[i] >> b);
        if (m->sop == SOP) p->role = (uint8_t)((m->hdr >> 8 & 1) | (m->hdr >> 5 & 1) << 1);
        start(p, m->sop, k);
        ok = true;
    }
    NVIC_EnableIRQ(USB_UCPD1_2_IRQn);
    return ok;
}

void phy_hard_reset(int port) { ph[port].r->CR |= UCPD_CR_TXHRST; }

static void received(uint8_t port, phy_t *p)
{
    pd_msg_t m;
    m.hdr = (uint16_t)(p->rx[0] | p->rx[1] << 8);
    m.sop = p->rx_sop;
    uint8_t n = (uint8_t)HDR_NDO(m.hdr);
    if (p->rx_pos < 2u + 4u * n) return;
    for (int i = 0; i < n; i++) {
        const uint8_t *b = &p->rx[2 + 4 * i];
        m.obj[i] = b[0] | (uint32_t)b[1] << 8 | (uint32_t)b[2] << 16 | (uint32_t)b[3] << 24;
    }
    if (n || HDR_TYPE(m.hdr) != C_GOODCRC) {
        if (p->tx_busy) return;           /* cannot acknowledge: let the partner retry */
        uint16_t h = (uint16_t)(C_GOODCRC | 1u << 6 | (uint16_t)HDR_ID(m.hdr) << 9);
        if (m.sop == SOP) h |= (uint16_t)((p->role & 1u) << 8 | (p->role >> 1 & 1u) << 5);
        p->tx[0] = (uint8_t)h;
        p->tx[1] = (uint8_t)(h >> 8);
        start(p, m.sop, 2);
    }
    push(port, &m);
}

void USB_UCPD1_2_IRQHandler(void)
{
    for (uint8_t i = 0; i < 2; i++) {
        phy_t *p = &ph[i];
        UCPD_TypeDef *r = p->r;
        uint32_t sr = r->SR;
        if (sr & UCPD_SR_TXIS) r->TXDR = p->tx_pos < p->tx_len ? p->tx[p->tx_pos++] : 0;
        if (sr & (UCPD_SR_TXMSGSENT | UCPD_SR_TXMSGDISC | UCPD_SR_TXMSGABT | UCPD_SR_TXUND)) {
            r->ICR = TX_FLAGS;
            p->tx_busy = false;
        }
        if (sr & (UCPD_SR_HRSTSENT | UCPD_SR_HRSTDISC)) {
            r->ICR = UCPD_ICR_HRSTSENTCF | UCPD_ICR_HRSTDISCCF;
            p->tx_busy = false;
        }
        if (sr & UCPD_SR_RXHRSTDET) {
            r->ICR = UCPD_ICR_RXHRSTDETCF;
            p->rx_busy = p->tx_busy = false;
            push(i, 0);
        }
        if (sr & UCPD_SR_RXORDDET) {
            r->ICR = UCPD_ICR_RXORDDETCF;
            p->rx_pos = 0;
            p->rx_busy = true;
            p->rx_sop = (uint8_t)(r->RX_ORDSET & UCPD_RX_ORDSET_RXORDSET);
        }
        if (sr & UCPD_SR_RXNE) {
            uint8_t b = (uint8_t)r->RXDR;
            if (p->rx_pos < sizeof p->rx) p->rx[p->rx_pos++] = b;
        }
        if (sr & UCPD_SR_RXOVR) { r->ICR = UCPD_ICR_RXOVRCF; p->rx_pos = 0; }
        if (sr & UCPD_SR_RXMSGEND) {
            r->ICR = UCPD_ICR_RXMSGENDCF;
            p->rx_busy = false;
            if (!(sr & UCPD_SR_RXERR) && p->rx_pos >= 2 && p->rx_sop <= SOP_P) received(i, p);
        }
    }
}

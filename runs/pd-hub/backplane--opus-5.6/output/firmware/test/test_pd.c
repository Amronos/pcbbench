/* Host simulation: runs the shipped src/pd.c against a model charger and a model laptop.
 * Time advances 100 us per step. The models acknowledge with GoodCRC and answer like real ports. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../src/pd.h"

static uint64_t us; static bool sw[NSW]; static int vchg, vup, v5;        /* mV */
static enum cc_mode ccm[NPORT]; static int cconly[NPORT]; static bool ng, rxon[NPORT];
static int fails, checks; static const char *cur;
#define CHECK(c) do { checks++; if (!(c)) { fails++; printf("  FAIL %s line %d: %s\n", cur, __LINE__, #c); } } while (0)

struct ev { uint64_t t; int kind, port, sop, n; uint8_t d[32]; };         /* 0: to hub rx, 1: tx done, 2: to partner, 3: HR to partner, 4: HR to hub */
static struct ev ev[64]; static int nev;
static bool busy[NPORT], in_isr;
static void push(int kind, int port, int sop, const uint8_t *d, int n, uint32_t dt)
{ struct ev *e = &ev[nev++]; if (nev > 60) abort(); e->t = us + dt; e->kind = kind; e->port = port; e->sop = sop; e->n = n; if (n) memcpy(e->d, d, n); }

/* model partner: charger (port CHG) or laptop (port UP) */
struct partner {
    bool on; int rev, cc; uint8_t tx_id; int rx_id; bool src, dfp;
    uint32_t caps[7]; int ncaps; uint64_t t_next; int state, sel_mv, pend_mv, sel_ma; int max_ma;
    bool pd, no_drswap, early_drswap; int want_mv; bool ignore_once; int req_seen, ps_rdy, hr; uint8_t pend_type; uint64_t pend_t; int drop;
} pt[NPORT];
static int cable_5a, ra; static int load_ma, hub_ma; static bool pg_fail;

uint32_t hal_ms(void) { return us / 1000; }
uint32_t hal_us(void) { return us; }
void hal_lock(void) {} void hal_unlock(void) {}
void hal_sw(enum sw s, bool on) { sw[s] = on; if (sw[SW_HV] && sw[SW_SRC5]) { printf("  FAIL %s: both laptop switches on\n", cur); fails++; exit(1); } }
int hal_sense(enum sense s)
{ switch (s) { case V_CHG: return vchg; case V_UP: return vup; case V_5V: return v5; case I_HV: return sw[SW_HV] ? load_ma : 0; case I_BUCK: return sw[SW_BUCKIN] ? hub_ma : 0; default: return 0; } }
bool hal_good(enum good g)
{ switch (g) { case PG_BUCKIN: return sw[SW_BUCKIN]; case PG_HV: return sw[SW_HV] && !pg_fail; case PG_SRC5: return sw[SW_SRC5]; case PG_BUCK: return sw[SW_BUCK] && vchg > 6500; default: return true; } }
void hal_cc(int p, enum cc_mode m, int cc) { ccm[p] = m; cconly[p] = cc; }
void hal_rp_ng(int p, bool n) { (void)p; ng = n; }
int hal_cc_level(int p, int cc)
{
    struct partner *q = &pt[p];
    if (ccm[p] == CC_RD) return q->on && cc == q->cc && (p == CHG || q->src || ccm[UP] == CC_RD) ? 3 : 0;     /* partner shows Rp 3 A */
    if (ccm[p] == CC_RP) { if (!q->on) return 2; if (cc == q->cc) return 1; return ra ? 0 : 2; }
    return 0;
}
void hal_rx(int p, bool on, int cc) { (void)cc; rxon[p] = on; }
bool hal_tx_busy(int p) { return busy[p]; }
void hal_tx(int p, int sop, const uint8_t *d, int n) { CHECK(in_isr || !busy[p]); busy[p] = true; push(1, p, 0, 0, 0, 100 + 27 * n); push(2, p, sop, d, n, 100 + 27 * n); }
void hal_tx_hard_reset(int p) { push(3, p, 0, 0, 0, 300); }

static void ptx(int p, int sop, int type, int n, const uint32_t *o, uint32_t dt)
{
    struct partner *q = &pt[p]; uint8_t b[30];
    uint16_t h = type | (q->rev - 1) << 6 | q->tx_id << 9 | n << 12 | (sop ? 1 << 8 : q->src << 8 | q->dfp << 5);
    b[0] = h; b[1] = h >> 8; for (int i = 0; i < n; i++) for (int k = 0; k < 4; k++) b[2 + 4 * i + k] = o[i] >> 8 * k;
    if (!sop) q->tx_id = (q->tx_id + 1) & 7;
    push(0, p, sop, b, 2 + 4 * n, dt);
}
static uint32_t pdo(int mv, int ma) { return (uint32_t)(mv / 50) << 10 | ma / 10; }
static void preset(struct partner *q) { q->tx_id = 0; q->rx_id = -1; q->state = 0; }

static void partner_rx(int p, int sop, const uint8_t *d, int n)
{
    struct partner *q = &pt[p]; uint16_t h = d[0] | d[1] << 8; int t = h & 31, no = h >> 12 & 7, mid = h >> 9 & 7; (void)n;
    uint32_t o[7]; for (int i = 0; i < no; i++) o[i] = d[2 + 4 * i] | d[3 + 4 * i] << 8 | d[4 + 4 * i] << 16 | (uint32_t)d[5 + 4 * i] << 24;
    if (!q->on || !q->pd) return;
    if (!no && t == 1) return;                                           /* GoodCRC */
    if (q->drop) { q->drop--; return; }                                  /* lost on the wire */
    if (sop == SOP1 && !cable_5a) return;
    uint16_t g = 1 | (q->rev - 1) << 6 | mid << 9 | (sop ? 1 << 8 : q->src << 8 | q->dfp << 5); uint8_t b[2] = { g, g >> 8 };
    push(0, p, sop, b, 2, 250);
    if (sop == SOP1) { uint32_t a[5] = { 0xff00u << 16 | 1u << 15 | 1u << 13 | 1u << 6 | 1, 0, 0, 0, 2u << 5 | 2 }; ptx(p, SOP1, 15, 5, a, 1500); return; }
    if (!no && t == 13) { q->rx_id = -1; q->tx_id = 0; ptx(p, SOP, 3, 0, 0, 1500); q->state = 0; return; }
    if (q->rx_id == mid) return;
    q->rx_id = mid;
    if (p == CHG) {
        if (no && t == 2) { int k = (o[0] >> 28) - 1; q->req_seen++; if (q->ignore_once) { q->ignore_once = false; return; }
            q->sel_ma = (o[0] >> 10 & 0x3ff) * 10; q->pend_mv = (q->caps[k] >> 10 & 0x3ff) * 50; ptx(p, SOP, 3, 0, 0, 2000); q->pend_t = us + 60000; q->pend_type = 6; }
        return;
    }
    if (no && t == 1) {                                                  /* laptop gets the hub's capabilities */
        int best = 0; for (int i = 0; i < no; i++) { int v = (o[i] >> 10 & 0x3ff) * 50; if (v <= q->want_mv) best = i; }
        memcpy(q->caps, o, 4 * no); q->ncaps = no; q->pend_mv = (o[best] >> 10 & 0x3ff) * 50; q->sel_ma = (o[best] & 0x3ff) * 10;
        uint32_t r = (uint32_t)(best + 1) << 28 | (q->sel_ma / 10) << 10 | q->sel_ma / 10; ptx(p, SOP, 2, 1, &r, 3000); q->state = 1; }
    else if (!no && t == 6) { q->ps_rdy++; q->sel_mv = q->pend_mv; CHECK(vup > q->sel_mv * 93 / 100 && vup < q->sel_mv * 107 / 100);
        if (q->early_drswap && !q->dfp) { q->early_drswap = false; ptx(p, SOP, 9, 0, 0, 5000); q->state = 9; } }
    else if (!no && t == 3 && q->state == 9) { q->dfp = true; q->state = 1; }
    else if (!no && t == 9) { if (q->no_drswap) ptx(p, SOP, 4, 0, 0, 2000); else { ptx(p, SOP, 3, 0, 0, 2000); q->pend_type = 99; q->pend_t = us + 2500; } }
}
static void step(void)
{
    us += 100;
    for (int i = 0; i < nev; i++) if (ev[i].t <= us) {
        struct ev e = ev[i]; ev[i--] = ev[--nev];
        if (e.kind == 0 && rxon[e.port]) { in_isr = true; pd_rx_isr(e.port, e.sop, e.d, e.n); in_isr = false; }
        if (e.kind == 1) { busy[e.port] = false; pd_tx_done_isr(e.port, true); }
        if (e.kind == 2) partner_rx(e.port, e.sop, e.d, e.n);
        if (e.kind == 3) { struct partner *q = &pt[e.port]; preset(q); q->hr++; if (e.port == CHG) { q->sel_mv = 0; q->t_next = us + 900000; } else { q->dfp = false; q->sel_mv = 0; } }
        if (e.kind == 4) pd_hard_reset_isr(e.port);
        i = -1; if (!nev) break;
    }
    struct partner *c = &pt[CHG], *l = &pt[UP];
    if (c->on && c->pd && us > c->t_next && !c->state) { ptx(CHG, SOP, 1, c->ncaps, c->caps, 0); c->state = 1; if (!c->sel_mv) c->sel_mv = 5000; }
    if (c->pend_type == 6 && us > c->pend_t) { c->pend_type = 0; c->sel_mv = c->pend_mv; ptx(CHG, SOP, 6, 0, 0, 30000); }
    if (l->pend_type == 99 && us > l->pend_t) { l->pend_type = 0; l->dfp = true; }
    /* supplies: slew 1 mV per us at most */
    int tc = c->on ? (c->sel_mv ? c->sel_mv : c->hr && us < c->t_next - 200000 ? 0 : 5000) : 0;
    vchg += tc > vchg + 100 ? 100 : tc < vchg - 100 ? -100 : tc - vchg;
    v5 = sw[SW_BUCK] && vchg > 6500 ? 5100 : sw[SW_SINK] ? vup : 0;
    int tu = sw[SW_HV] ? vchg : sw[SW_SRC5] ? v5 : (l->on && ccm[UP] == CC_RD) ? 5000 : 0;
    int sl = tu < vup && !sw[SW_DISCH] && !sw[SW_HV] ? 5 : 60;
    vup += tu > vup + sl ? sl : tu < vup - sl ? -sl : tu - vup;
    pd_task();
}
static void run(int ms) { for (int i = 0; i < ms * 10; i++) step(); }
static struct pd_info I(void) { struct pd_info i; pd_info(&i); return i; }
static void start(const char *n)
{
    cur = n; printf("%s\n", n); nev = 0; busy[0] = busy[1] = false; vchg = vup = v5 = 0; memset(pt, 0, sizeof pt); memset(sw, 0, sizeof sw); us += 1000000;
    ra = 0; cable_5a = 0; load_ma = 0; hub_ma = 100; pg_fail = false;
    for (int i = 0; i < 2; i++) { pt[i].rx_id = -1; pt[i].rev = 3; pt[i].pd = true; pt[i].cc = 1; }
    pt[UP].want_mv = 20000; pd_init(); run(20);
}
static void charger(int w, int rev)
{
    struct partner *c = &pt[CHG]; c->on = true; c->src = c->dfp = true; c->rev = rev; c->cc = 2; c->t_next = us + 250000; preset(c); c->sel_mv = 0; c->hr = 0;
    int n = 0; c->caps[n++] = pdo(5000, 3000); if (w >= 27) c->caps[n++] = pdo(9000, 3000); if (w >= 45) c->caps[n++] = pdo(15000, 3000);
    if (w >= 60) c->caps[n++] = pdo(20000, w * 50);
    if (w >= 100) c->caps[n++] = 3u << 30 | 0x1234567;                    /* with an APDO */
    c->ncaps = n;
}
static void laptop(int rev, int cc, bool emark) { struct partner *l = &pt[UP]; l->on = true; l->rev = rev; l->cc = cc; ra = cable_5a = emark; preset(l); }

int main(void)
{
    struct pd_info i;
    start("bus powered, non-PD laptop"); laptop(3, 1, false); run(1500); i = I();
    CHECK(!i.up_src && i.usb_on && sw[SW_SINK] && sw[SW_MUX_ON] && sw[SW_MUX_CC1] && sw[SW_VBUS_DET] && sw[SW_HUB_RUN]);
    start("bus powered, flipped plug"); laptop(3, 2, false); run(1500); CHECK(I().usb_on && !sw[SW_MUX_CC1]);
    pt[UP].on = false; run(200); CHECK(!I().usb_on);

    start("100 W charger, 5 A cable, PD3 laptop"); laptop(3, 1, true); run(800); charger(100, 3); run(4000); i = I();
    printf("  laptop %d mV %d mA, charger %d mV %d mA\n", i.up_mv, i.up_ma, i.chg_mv, i.chg_ma);
    CHECK(i.up_src && i.up_mv == 20000 && i.up_ma == 4750 && i.chg_mv == 20000 && i.chg_ma == 5000);
    CHECK(i.usb_on && !i.up_dfp && pt[UP].dfp && !sw[SW_SINK] && sw[SW_HV] && !sw[SW_SRC5] && sw[SW_VCONN2] && !sw[SW_VCONN1]);
    CHECK(pt[UP].hr == 0 && pt[CHG].hr == 0);
    hub_ma = 1500; run(3000); i = I(); printf("  hub drawing 30 W: laptop %d mA\n", i.up_ma); CHECK(i.up_mv == 20000 && i.up_ma >= 3200 && i.up_ma <= 3500);
    hub_ma = 100; run(15000); i = I(); printf("  hub idle again: laptop %d mA\n", i.up_ma); CHECK(i.up_ma >= 4550 && pt[UP].hr == 0);
    pt[CHG].on = false; run(1200); i = I(); CHECK(!i.up_src && !sw[SW_HV] && !sw[SW_BUCK] && sw[SW_SINK] && i.usb_on); CHECK(vup > 4900);

    start("charger first, then laptop, PD2"); charger(65, 2); run(1000); laptop(2, 2, false); run(3000); i = I();
    printf("  laptop %d mV %d mA\n", i.up_mv, i.up_ma); CHECK(i.up_mv == 20000 && i.up_ma == 3000 && i.usb_on && pt[UP].dfp && !sw[SW_MUX_CC1]);
    pt[UP].on = false; run(500); CHECK(vup < 800 && !sw[SW_HV] && !sw[SW_SRC5] && !I().usb_on); CHECK(I().chg_mv == 20000);
    laptop(2, 1, false); run(3000); CHECK(I().up_mv == 20000 && I().usb_on);

    start("laptop wants 15 V"); charger(100, 3); pt[UP].want_mv = 15000; laptop(3, 1, true); run(4000); i = I(); printf("  laptop %d mV %d mA, charger %d mV\n", i.up_mv, i.up_ma, i.chg_mv);
    CHECK(i.up_mv == 15000 && i.chg_mv == 15000 && i.up_ma == 2650 && i.usb_on);
    start("laptop wants 5 V only"); charger(100, 3); pt[UP].want_mv = 5000; laptop(3, 1, false); run(4000); i = I();
    CHECK(i.up_mv == 5000 && i.up_ma == 3000 && i.chg_mv == 20000 && sw[SW_SRC5] && i.usb_on);

    start("5 V only charger stays unused"); laptop(3, 1, false); charger(15, 3); run(3000); i = I(); CHECK(!i.up_src && i.usb_on && !sw[SW_BUCK]);
    start("charger without PD"); laptop(3, 1, false); charger(15, 3); pt[CHG].pd = false; run(6000); CHECK(!I().up_src && I().usb_on && pt[CHG].hr == 2);
    start("laptop without PD gets 5 V"); charger(100, 3); pt[UP].pd = false; laptop(3, 1, false); run(4000); CHECK(sw[SW_SRC5] && vup > 4900 && I().up_mv == 0);

    start("laptop starts the data swap"); charger(100, 3); pt[UP].early_drswap = true; laptop(3, 1, true); run(4000); CHECK(I().usb_on && pt[UP].dfp && I().up_mv == 20000);
    start("laptop refuses the data swap"); charger(100, 3); pt[UP].no_drswap = true; laptop(3, 1, true); run(9000); i = I(); CHECK(!i.usb_on && i.up_mv == 20000 && pt[UP].hr == 0);
    start("lost messages are repeated"); charger(100, 3); laptop(3, 1, true); pt[CHG].drop = 2; pt[UP].drop = 2; run(5000); CHECK(I().up_mv == 20000 && pt[CHG].hr == 0);
    start("charger ignores a request"); charger(100, 3); pt[CHG].ignore_once = true; laptop(3, 1, true); run(7000); CHECK(pt[CHG].hr == 1 && I().up_mv == 20000);
    start("hard reset from laptop"); charger(100, 3); laptop(3, 1, true); run(4000); preset(&pt[UP]); pt[UP].dfp = false; push(4, UP, 0, 0, 0, 0); run(300); CHECK(!sw[SW_HV] && !sw[SW_SRC5]); run(4000); CHECK(I().up_mv == 20000 && I().usb_on);
    start("latched eFuse"); charger(100, 3); laptop(3, 1, true); run(4000); pg_fail = true; run(300); CHECK(sw[SW_LED_FAULT] && !sw[SW_HV]); pg_fail = false; run(6000); CHECK(I().up_mv == 20000 && !sw[SW_LED_FAULT]);
    start("charger overload"); charger(100, 3); laptop(3, 1, true); run(4000); load_ma = 6000; run(1900); CHECK(!sw[SW_HV]); load_ma = 0;
    printf("%d checks, %d failed\n", checks, fails); return fails != 0;
}

/* Host test: the real policy code against a simulated charger, cable and laptop.
 * This proves the protocol logic, not the electrical behaviour of the board. */
#include <stdio.h>
#include <string.h>
#include "../src/hub.h"

static int fails, checks;
#define CHECK(c) do { checks++; if (!(c)) { fails++; printf("FAIL %s:%d %s (t=%u ms, up=%d chg=%d)\n", \
    __func__, __LINE__, #c, now / 1000, h.up.st, h.chg.st); } } while (0)

static uint32_t now;
static hub_t h;

/* one simulated partner per port */
typedef struct {
    bool present, pd, cable, reject_drs, sees_hub;
    uint32_t caps[7]; uint8_t n;
    uint8_t id, last;
    uint32_t v, vtarget, tcap, trdy;
    bool contract, host;
    int  cc; uint32_t got_mv, got_ma; uint8_t want_pos; int hr, req; uint8_t cable_rating;
    uint32_t offers[7]; uint8_t no;
    uint32_t load;
} peer_t;
static peer_t C, L;

typedef struct { pd_msg_t m; int port; uint32_t t; } ev_t;
static ev_t q[64]; static int nq;
static cc_mode_t mode[2]; static int phy_cc[2]; static bool gate, disch, three_a; static int vcc, resets;
static int orient = -1; static uint32_t vup, sys_load_mw; static bool tripped;

static void push(int port, uint8_t sop, uint16_t hdr, const uint32_t *o, uint32_t dt)
{
    ev_t *e = &q[nq++];
    e->port = port; e->t = now + dt; e->m.sop = sop; e->m.hdr = hdr;
    for (unsigned i = 0; i < HDR_NDO(hdr); i++) e->m.obj[i] = o[i];
}
static void peer_send(int port, uint8_t type, const uint32_t *o, int n, uint32_t dt)
{
    peer_t *p = port ? &L : &C;
    push(port, SOP, (uint16_t)(type | 1 << 6 | n << 12 | p->id << 9), o, dt);
    p->id = (p->id + 1) & 7;
}

bool phy_send(int port, const pd_msg_t *m)
{
    peer_t *p = port ? &L : &C;
    uint8_t t = HDR_TYPE(m->hdr), n = HDR_NDO(m->hdr);
    if (phy_cc[port] < 0 || !p->present) return true;
    if (m->sop == SOP_P) {
        if (p->cable && vcc >= 0) {
            push(port, SOP_P, (uint16_t)(C_GOODCRC | HDR_ID(m->hdr) << 9), 0, 800);
            uint32_t o[5] = {0xFF008041u, 0x18000000u, 0, 0, (uint32_t)p->cable_rating << 5};
            push(port, SOP_P, (uint16_t)(D_VDM | 5 << 12), o, 3000);
        }
        return true;
    }
    if (!p->pd) return true;
    push(port, SOP, (uint16_t)(C_GOODCRC | HDR_ID(m->hdr) << 9), 0, 800);
    if (port == PORT_CHG) {
        if (n && t == D_REQUEST) {
            int pos = m->obj[0] >> 28;
            p->req++;
            if (pos < 1 || pos > p->n) { peer_send(port, C_REJECT, 0, 0, 3000); return true; }
            p->got_mv = PDO_MV(p->caps[pos - 1]);
            peer_send(port, C_ACCEPT, 0, 0, 3000);
            p->vtarget = p->got_mv; p->trdy = now + MS(35 + 150);
            p->contract = true;
        }
    } else {
        if (n && t == D_SRC_CAP) {
            memcpy(p->offers, m->obj, 4u * n); p->no = n;
            uint8_t pos = p->want_pos && p->want_pos <= n ? p->want_pos : n;
            uint32_t ma = PDO_MA(m->obj[pos - 1]);
            uint32_t rdo = (uint32_t)pos << 28 | (ma / 10) << 10 | ma / 10;
            p->got_mv = PDO_MV(m->obj[pos - 1]); p->got_ma = ma; p->req++;
            peer_send(port, D_REQUEST, &rdo, 1, 5000);
        } else if (!n && t == C_PS_RDY) {
            p->contract = true;
            CHECK(vup > p->got_mv * 92 / 100 && vup < p->got_mv * 108 / 100);
        } else if (!n && t == C_DR_SWAP) {
            if (!p->reject_drs) p->host = true;
            peer_send(port, p->reject_drs ? C_REJECT : C_ACCEPT, 0, 0, 3000);
        }
    }
    return true;
}
void phy_hard_reset(int port)
{
    peer_t *p = port ? &L : &C;
    p->hr++; p->id = 0; p->contract = false; if (port) p->host = false;
    if (!port && p->present && p->pd) { p->v = 0; p->vtarget = 5000; p->tcap = now + MS(900); }
}
void cc_set(int p, cc_mode_t m) { mode[p] = m; }
void cc_read(int port, uint8_t v[2])
{
    peer_t *p = port ? &L : &C;
    v[0] = v[1] = mode[port] == CC_RP ? 2 : 0;
    if (!p->present) return;
    if (mode[port] == CC_RP) { v[p->cc] = 1; if (p->cable) v[!p->cc] = 0; }
    if (mode[port] == CC_RD) v[p->cc] = 3;
}
void phy_enable(int p, int cc) { phy_cc[p] = cc; }
void up_switch(bool g, bool d, int v)
{
    if (g && !gate) CHECK(vup < 900 && C.v < 5600); /* never connect a live or high rail */
    if (!g) tripped = false;
    gate = g; disch = d; vcc = v;
}
void up_orientation(int cc) { orient = cc; resets++; }
void chg_cc_connect(bool on) { (void)on; }
uint32_t chg_mv(void) { return C.present ? C.v : 0; }
uint32_t up_mv(void) { return vup; }
uint32_t up_ma(void) { return L.load; }
uint32_t iup_ma(void) { return 0; }
uint32_t sys_ma(void) { return C.present && C.v ? sys_load_mw * 1000 / C.v : 0; }
void c_ports_1a5(bool on) { three_a = on; }
void led_charge(bool on) { (void)on; }
void led_fault(bool on) { (void)on; }

static void step(void)
{
    now += 100;
    /* charger supply and messages */
    if (C.present) {
        if (C.v != C.vtarget) C.v = C.v < C.vtarget ? (C.v + 20 > C.vtarget ? C.vtarget : C.v + 20)
                                                    : (C.v < C.vtarget + 20 ? C.vtarget : C.v - 20);
        if (C.pd && phy_cc[0] >= 0 && !C.contract && now >= C.tcap) {
            peer_send(PORT_CHG, D_SRC_CAP, C.caps, C.n, 100); C.tcap = now + MS(150);
        }
        if (C.trdy && now >= C.trdy) { C.trdy = 0; peer_send(PORT_CHG, C_PS_RDY, 0, 0, 100); }
    }
    /* laptop side VBUS: from us, or from the laptop when it sees Rd */
    if (gate) vup = C.present && !tripped ? C.v : 0;
    else if (L.present && mode[1] == CC_RD) vup = 5000;
    else if (vup) vup -= vup > 60 ? (disch || !L.present ? 60 : 5) : vup;
    if (!gate) { L.contract = false; L.host = mode[1] == CC_RD && L.present; }
    for (int i = 0; i < nq; i++)
        if (now >= q[i].t) {
            ev_t e = q[i];
            memmove(&q[i], &q[i + 1], sizeof q[0] * (unsigned)(nq - i - 1)); nq--; i--;
            if (phy_cc[e.port] >= 0) hub_rx(&h, e.port, &e.m, now);
        }
    hub_run(&h, now);
}
static void run(uint32_t ms) { for (uint32_t i = 0; i < ms * 10; i++) step(); }
static void reset(void)
{
    memset(&C, 0, sizeof C); memset(&L, 0, sizeof L);
    nq = 0; gate = false; vup = 0; sys_load_mw = 2000; orient = -1; phy_cc[0] = phy_cc[1] = -1; resets = 0;
    hub_init(&h, now);
}
static void charger(int watts)
{
    static const uint16_t mv[] = {5000, 9000, 15000, 20000};
    C.present = true; C.pd = true; C.v = C.vtarget = 5000; C.id = 0; C.contract = false; C.tcap = now + MS(50);
    C.n = 0; C.cc = 1; C.trdy = 0;
    for (int i = 0; i < 4; i++) {
        uint32_t ma = (uint32_t)watts * 1000000u / mv[i];
        uint32_t lim = i == 3 ? 5000 : 3000;
        if (ma > lim) ma = lim;
        if (i == 3 && watts < 45) break;
        C.caps[C.n++] = PDO_FIXED(mv[i], ma);
    }
}
static void laptop(bool pd, int rating, int cc) { L.present = true; L.pd = pd; L.cable = rating > 0; L.cable_rating = (uint8_t)rating; L.cc = cc; L.id = 0; }

static void t_offer(void)
{
    uint32_t c[4] = {PDO_FIXED(5000, 3000), PDO_FIXED(9000, 3000), PDO_FIXED(20000, 5000), 0xC0000000u}, o[7];
    CHECK(offer_build(c, 4, 5000, 5000, o) == 3);
    CHECK(PDO_MA(o[0]) == 2000 && PDO_MA(o[2]) == 4750 && PDO_MV(o[2]) == 20000);
    CHECK(offer_build(c, 4, 5000, 3000, o) == 3 && PDO_MA(o[2]) == 3000);
    CHECK(sink_pick(c, 4, 9000) == 2 && sink_pick(c, 4, 8000) == 1 && sink_pick(c, 4, 20000) == 3);
}
static void t_bus_powered(void)
{
    reset(); laptop(true, 1, 1); run(1000);
    CHECK(h.up.st == UP_SNK && orient == 1 && !gate && L.host);
    L.present = false; vup = 0; run(400);
    CHECK(h.up.st == UP_RD_WAIT);
    laptop(true, 1, 0); run(500);
    CHECK(h.up.st == UP_SNK && orient == 0);
}
static void t_charge_100w(void)
{
    reset(); charger(100); run(600); laptop(true, 2, 0); run(3000);
    CHECK(L.contract && L.got_mv == 20000 && L.got_ma == 4750 && L.host && gate);
    CHECK(C.v == 20000 && h.up.resets == 0 && L.hr == 0 && C.hr == 0 && !three_a);
    run(20000); CHECK(L.contract && L.hr == 0 && L.req == 1);
}
static void t_3a_cable(void)
{
    reset(); charger(100); laptop(true, 1, 1); run(6000);
    CHECK(L.contract && L.got_ma == 3000 && L.host && orient == 1);
    CHECK(three_a);
    L.present = false; run(300); CHECK(!gate && h.up.st < UP_PREP);
    L = (peer_t){0}; laptop(true, 0, 0); run(4000); CHECK(L.contract && L.got_ma == 3000);
}
static void t_hot_plug_charger(void)
{
    reset(); laptop(true, 2, 0); run(1000); CHECK(h.up.st == UP_SNK);
    charger(65); run(5000);
    CHECK(L.contract && L.got_mv == 20000 && L.got_ma == 3000 && L.host);
    C.present = false; run(2); CHECK(!gate);
    run(1500); CHECK(h.up.st == UP_SNK && L.host);
}
static void t_load_sharing(void)
{
    reset(); charger(100); laptop(true, 2, 0); run(5000); CHECK(L.got_ma == 4750);
    sys_load_mw = 22000; run(1500);
    CHECK(L.contract && L.got_ma == 3750 && L.hr == 0 && L.req == 2);
    sys_load_mw = 2000; run(3000); CHECK(L.got_ma == 3750);
    run(9000); CHECK(L.got_ma == 4750 && L.req == 3);
}
static void t_non_pd(void)
{
    reset(); charger(100); laptop(false, 1, 0); run(9000);
    CHECK(h.up.st == UP_SNK && L.host && C.v == 9000);
    reset(); charger(100); laptop(true, 2, 0); L.reject_drs = true; run(12000);
    CHECK(h.up.st == UP_SNK && L.host);
    reset(); C.present = true; C.v = C.vtarget = 5000; laptop(true, 2, 0); run(9000); /* 5 V adapter */
    CHECK(h.chg.st == SNK_TYPEC && h.up.st == UP_SNK && L.host);
    reset(); charger(18); laptop(true, 2, 0); run(5000); CHECK(h.up.st == UP_SNK && L.host);
}
static void t_faults(void)
{
    reset(); charger(100); laptop(true, 2, 0); run(5000);
    hub_hard_reset(&h, PORT_UP, now); L.id = 0; run(20); CHECK(gate); run(20); CHECK(!gate);
    run(4000); CHECK(L.contract && L.got_mv == 20000 && L.host);
    L.load = 6200; run(300); CHECK(!gate && h.up.fault); L.load = 0;
    run(4000); CHECK(L.contract);
    h.up.fault = false; tripped = true; run(40); CHECK(!gate && h.up.fault); /* hardware protection opened */
    run(4000); CHECK(L.contract && C.v == 20000);
    uint32_t bad = 7u << 28; peer_send(PORT_UP, D_REQUEST, &bad, 1, 100); run(50); CHECK(L.contract && C.v == 20000);
    peer_send(PORT_UP, C_PR_SWAP, 0, 0, 100); run(50); CHECK(h.up.st == UP_READY);
    peer_send(PORT_UP, C_SOFT_RESET, 0, 0, 100); run(1500); CHECK(L.contract && h.up.st == UP_READY);
    /* charger withdraws 20 V */
    C.n = 2; C.contract = false; C.tcap = now; run(6000);
    CHECK(L.contract && L.got_mv == 9000 && C.v == 9000);
}
static void t_low_request(void)
{
    reset(); charger(100); laptop(true, 2, 0); L.want_pos = 1; run(3000);
    CHECK(L.contract && L.got_mv == 5000 && C.v == 5000);
    L.want_pos = 3; peer_send(PORT_UP, C_GET_SRC_CAP, 0, 0, 100); run(1000);
    CHECK(L.contract && C.v == 15000 && L.hr == 0);
}
int main(void)
{
    t_offer(); t_bus_powered(); t_charge_100w(); t_3a_cable(); t_hot_plug_charger();
    t_load_sharing(); t_non_pd(); t_faults(); t_low_request();
    now = 0xFFFFFFFFu - MS(2000); t_charge_100w(); /* timer wrap; exercises signed compares */
    printf("%d checks, %d failed\n", checks, fails);
    return fails != 0;
}

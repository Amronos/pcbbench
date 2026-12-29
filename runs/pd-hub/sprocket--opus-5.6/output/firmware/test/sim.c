/* Runs the real protocol and policy code against a modelled charger, laptop and cable. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../src/hub.h"

enum { STEP_US = 50, NEVER = 0 };
#define FIXED(mv, ma) ((uint32_t)((mv) / 50) << 10 | (ma) / 10)

struct out { uint64_t at; int code, n; uint32_t obj[7]; };

struct peer {
    int port, sop;
    bool source, dfp, waiting;
    int rev, tx_id, rx_id, tries, nout, ack_id;
    uint64_t ack_at, deadline;
    struct out out[8];
    void (*on_msg)(const struct msg *);
};

struct options {
    const char *name;
    bool laptop_pd, pr_swap, dr_swap, vconn_swap;
    int cable_ma, charger_ma, loss, rev;
    double hub_watts;
    int charger_at, laptop_at;
};

static struct options o;
static uint64_t now;
static struct { bool busy, from_hub; int sop, len; uint8_t f[30]; uint64_t end; } wire[PORTS];
static struct peer chg, lap, cable;
static struct { bool plugged, on; double v, target; uint64_t on_at, target_at, caps_at; double next; bool contract; int pos; } C;
static struct { bool plugged, attached, contract, asked, vbus, swapping, role_change; int line, mv, ma, asked_mv, asked_ma; uint64_t seen, since, vbus_at, off_at, caps_at, accept_at, reset_at; } L;
static struct { enum cc_mode mode[PORTS]; int lines[PORTS]; bool gate, discharge, det, mux, led; int vconn; unsigned off; } H;
static double vup;
static bool powered;
static uint64_t boot_at;
static int brownouts, failures, det_drops;
static int fault;
static bool verbose;

static void fail(const char *what)
{
    printf("  FAIL at %.1f ms: %s\n", now / 1000.0, what);
    failures++;
}

/* ---- Wire and peers ---- */

static void trace(const char *who, const uint8_t *f, int len)
{
    uint16_t h = f[0] | f[1] << 8;
    if (verbose && len > 2)
        printf("  %8.1f %s data %d, first object %08x\n", now / 1000.0, who, h & 31, f[2] | f[3] << 8 | f[4] << 16 | (unsigned)f[5] << 24);
    else if (verbose && (h & 31) != M_GOODCRC)
        printf("  %8.1f %s control %d\n", now / 1000.0, who, h & 31);
}

static bool transmit(int port, bool from_hub, int sop, const uint8_t *f, int len)
{
    if (wire[port].busy)
        return false;
    trace(from_hub ? port ? "hub to charger" : "hub to laptop " : port ? "charger       " : sop ? "cable         " : "laptop        ", f, len);
    wire[port].busy = true;
    wire[port].from_hub = from_hub;
    wire[port].sop = sop;
    wire[port].len = len;
    memcpy(wire[port].f, f, len);
    wire[port].end = now + (64 + 20 + 10 * (len + 4) + 5) * 1000 / 300;
    return true;
}

static void post(struct peer *p, int delay_ms, int code, const uint32_t *obj, int n)
{
    if (p->nout == 8)
        return;
    struct out *q = &p->out[p->nout++];
    q->at = now + delay_ms * 1000 + 2000;
    q->code = code;
    q->n = n;
    if (n)
        memcpy(q->obj, obj, 4 * n);
}

static void peer_reset(struct peer *p)
{
    p->tx_id = p->nout = p->tries = 0;
    p->rx_id = -1;
    p->waiting = false;
    p->ack_at = NEVER;
}

static void peer_frame(struct peer *p, const uint8_t *f, int len)
{
    uint16_t h = f[0] | f[1] << 8;
    int id = h >> 9 & 7, n = h >> 12 & 7, type = h & 31;
    if (len != 2 + 4 * n)
        fail("length does not match the header");
    if (p->sop == SOP && (h >> 8 & 1) == p->source && !L.swapping)
        fail("hub sent the wrong power role");
    if (p->sop == SOP && p == &lap && (h >> 5 & 1) == p->dfp && !L.swapping && type != M_GOODCRC)
        fail("hub sent the wrong data role");
    if (!n && type == M_GOODCRC) {
        if (p->waiting && id == p->tx_id) {
            p->waiting = false;
            p->tries = 0;
            p->tx_id = (id + 1) & 7;
            if (p == &lap && L.role_change && p->out[0].code == M_ACCEPT) {
                lap.dfp = !lap.dfp;
                L.role_change = false;
            }
            memmove(p->out, p->out + 1, sizeof p->out[0] * --p->nout);
        }
        return;
    }
    p->ack_at = now + 100;
    p->ack_id = id;
    if (!n && type == M_SOFT_RESET) {
        p->rx_id = -1;
        p->tx_id = 0;
        p->nout = 0;
        p->waiting = false;
    }
    if (id == p->rx_id)
        return;
    p->rx_id = id;
    struct msg m = {p->sop, type + (n ? M_DATA : 0), n, {0}};
    memcpy(m.obj, f + 2, 4 * n);
    p->on_msg(&m);
}

static void peer_step(struct peer *p)
{
    uint8_t f[30];
    if (wire[p->port].busy)
        return;
    uint16_t h = p->rev << 6 | (p->sop == SOP ? p->source << 8 | p->dfp << 5 : 1 << 8);
    if (p->ack_at && now >= p->ack_at) {
        h |= M_GOODCRC | p->ack_id << 9;
        p->ack_at = NEVER;
        transmit(p->port, false, p->sop, (uint8_t[]){h, h >> 8}, 2);
        return;
    }
    if (p->ack_at || (p->waiting && now < p->deadline) || !p->nout || now < p->out[0].at)
        return;
    if (p->waiting && ++p->tries > 3) {
        p->waiting = false;
        p->tries = 0;
        p->tx_id = (p->tx_id + 1) & 7;
        memmove(p->out, p->out + 1, sizeof p->out[0] * --p->nout);
        return;
    }
    struct out *q = &p->out[0];
    h |= (q->code & 31) | p->tx_id << 9 | q->n << 12;
    f[0] = h;
    f[1] = h >> 8;
    memcpy(f + 2, q->obj, 4 * q->n);
    transmit(p->port, false, p->sop, f, 2 + 4 * q->n);
    p->waiting = true;
    p->deadline = wire[p->port].end + 1100;
}

static void wire_step(int port)
{
    if (!wire[port].busy || now < wire[port].end)
        return;
    wire[port].busy = false;
    bool lost = rand() % 100 < o.loss;
    if (wire[port].from_hub) {
        prl_on_tx_end(port, true);
        if (lost)
            return;
        if (port == CHARGER && C.on)
            peer_frame(&chg, wire[port].f, wire[port].len);
        else if (port == LAPTOP && wire[port].sop == SOP && L.attached && o.laptop_pd)
            peer_frame(&lap, wire[port].f, wire[port].len);
        else if (port == LAPTOP && wire[port].sop == SOP1 && H.vconn && o.cable_ma)
            peer_frame(&cable, wire[port].f, wire[port].len);
    } else if (!lost && powered) {
        prl_on_frame(port, wire[port].sop, wire[port].f, wire[port].len);
    }
}

/* ---- Charger ---- */

static uint32_t charger_caps[5];

static void charger_msg(const struct msg *m)
{
    if (m->code == M_REQUEST) {
        int pos = m->obj[0] >> 28 & 7;
        if (pos < 1 || pos > 5)
            fail("bad request to the charger");
        post(&chg, 1, M_ACCEPT, 0, 0);
        C.next = (charger_caps[pos - 1] >> 10 & 0x3FF) * 50;
        C.target_at = now + 35000;
        C.contract = true;
        C.pos = pos;
        post(&chg, 80, M_PS_RDY, 0, 0);
    } else if (m->code == M_SOFT_RESET) {
        post(&chg, 0, M_ACCEPT, 0, 0);
        C.contract = false;
        C.caps_at = now + 10000;
    }
}

static void charger_hard_reset(void)
{
    peer_reset(&chg);
    C.contract = false;
    C.next = 0;
    C.target_at = now + 30000;
    C.on_at = now + 800000;
}

static void charger_step(void)
{
    if (!C.plugged) {
        C.on = false;
        C.target = 0;
    } else if (!C.on && !C.on_at) {
        C.on_at = now + 120000;
    }
    if (C.target_at && now >= C.target_at) {
        C.target = C.next;
        C.target_at = NEVER;
    }
    if (C.on_at && now >= C.on_at) {
        C.on = true;
        C.target = 5000;
        C.on_at = NEVER;
        C.caps_at = now + 150000;
        peer_reset(&chg);
    }
    if (C.on && C.caps_at && now >= C.caps_at) {
        C.caps_at = C.contract ? NEVER : now + 150000;
        if (!C.contract)
            post(&chg, 0, M_SOURCE_CAPS, charger_caps, 5);
    }
    double d = C.target - C.v;
    C.v += fabs(d) < 40 ? d : d > 0 ? 40 : -40;
    peer_step(&chg);
}

/* ---- Laptop ---- */

static void laptop_msg(const struct msg *m)
{
    uint32_t obj;
    switch (m->code) {
    case M_SOURCE_CAPS: {
        int best = 0, mw = 0;
        if (lap.source)
            break;
        for (int i = 0; i < m->n; i++) {
            int p = (m->obj[i] >> 10 & 0x3FF) * 50 * (m->obj[i] & 0x3FF) / 100;
            if (p > mw) {
                mw = p;
                best = i;
            }
        }
        L.asked = true;
        L.asked_mv = (m->obj[best] >> 10 & 0x3FF) * 50;
        L.asked_ma = (m->obj[best] & 0x3FF) * 10;
        if (L.asked_ma > 3000 && o.cable_ma < 5000)
            fail("offered more than 3 A over a 3 A cable");
        obj = (uint32_t)(best + 1) << 28 | (L.asked_ma / 10) << 10 | L.asked_ma / 10;
        post(&lap, 3, M_REQUEST, &obj, 1);
        break;
    }
    case M_ACCEPT:
        L.accept_at = now;
        break;
    case M_REQUEST:
        post(&lap, 1, M_ACCEPT, 0, 0);
        post(&lap, 30, M_PS_RDY, 0, 0);
        L.contract = true;
        obj = 0xFF008001;
        post(&lap, 60, M_VDM, &obj, 1);
        break;
    case M_PS_RDY:
        if (L.swapping) {
            uint64_t ack = lap.ack_at;
            L.swapping = false;
            peer_reset(&lap);
            lap.ack_at = ack;
        } else if (!lap.source && L.asked) {
            if (now - L.accept_at > 500000)
                fail("laptop waited too long for PS_RDY");
            if (fabs(vup - L.asked_mv) > 300)
                fail("PS_RDY before the voltage was right");
            L.contract = true;
            L.asked = false;
            L.mv = L.asked_mv;
            L.ma = L.asked_ma;
        }
        break;
    case M_DR_SWAP:
        L.role_change = o.dr_swap;
        post(&lap, 0, o.dr_swap ? M_ACCEPT : M_REJECT, 0, 0);
        break;
    case M_VCONN_SWAP:
        post(&lap, 0, o.vconn_swap ? M_ACCEPT : M_REJECT, 0, 0);
        break;
    case M_PR_SWAP:
        post(&lap, 0, o.pr_swap ? M_ACCEPT : M_REJECT, 0, 0);
        if (o.pr_swap) {
            L.swapping = true;
            L.contract = false;
            L.caps_at = NEVER;
            L.off_at = now + 40000;
        }
        break;
    case M_SOFT_RESET:
        post(&lap, 0, M_ACCEPT, 0, 0);
        if (lap.source)
            L.caps_at = now + 10000;
        break;
    default:
        break;
    }
}

static void laptop_hard_reset(void)
{
    peer_reset(&lap);
    L.contract = L.asked = L.swapping = L.role_change = false;
    L.reset_at = now;
    lap.dfp = lap.source;
    if (lap.source) {
        L.vbus = false;
        L.vbus_at = now + 800000;
    }
    L.since = now;
}

static void laptop_detach(void)
{
    peer_reset(&lap);
    L.attached = L.contract = L.vbus = L.swapping = L.asked = L.role_change = false;
    L.vbus_at = L.off_at = L.caps_at = L.seen = NEVER;
}

static void laptop_step(void)
{
    enum cc_mode hub_cc = H.lines[LAPTOP] >> (L.line - 1) & 1 ? H.mode[LAPTOP] : CC_OPEN;
    if (!L.plugged) {
        laptop_detach();
        return;
    }
    if (!L.attached) {
        if (!L.seen)
            lap.source = now / 1000 % 73 < 36;
        bool match = lap.source ? hub_cc == CC_RD : hub_cc == CC_RP;
        L.seen = !match ? NEVER : L.seen ? L.seen : now;
        if (match && now - L.seen > 110000 && (lap.source || vup > 4500)) {
            L.attached = true;
            L.since = now;
            lap.dfp = lap.source;
            peer_reset(&lap);
            if (lap.source)
                L.vbus_at = now + 5000;
        }
        return;
    }
    if (L.vbus_at && now >= L.vbus_at) {
        L.vbus_at = NEVER;
        L.vbus = true;
        L.caps_at = now + 100000;
    }
    if (L.off_at && now >= L.off_at) {
        L.off_at = NEVER;
        L.vbus = false;
        lap.source = false;
        L.since = now;
        post(&lap, 20, M_PS_RDY, 0, 0);
    }
    if (lap.source && L.vbus && o.laptop_pd && L.caps_at && now >= L.caps_at) {
        uint32_t pdo = FIXED(5000, 3000) | 1 << 29 | 1 << 25;
        L.caps_at = now + 150000;
        if (!L.contract)
            post(&lap, 0, M_SOURCE_CAPS, &pdo, 1);
    }
    bool match = lap.source ? hub_cc == CC_RD : L.swapping || vup > 3600;
    if (match)
        L.since = now;
    if (now - L.since > (lap.source ? 20000 : 1500000) || (!lap.source && hub_cc == CC_OPEN))
        laptop_detach();
    peer_step(&lap);
}

static void cable_msg(const struct msg *m)
{
    if (m->code != M_VDM || m->obj[0] != 0xFF00A001)
        fail("unexpected message to the cable");
    uint32_t reply[5] = {0xFF00A041, 3u << 27, 0, 0, (o.cable_ma == 5000 ? 2 : 1) << 5};
    post(&cable, 0, M_VDM, reply, 5);
}

/* ---- Hub hardware ---- */

uint32_t hal_us(void) { return now; }
uint32_t hal_ms(void) { return now / 1000; }
uint32_t hal_lock(void) { return 0; }
void hal_unlock(uint32_t s) { (void)s; }
void hal_cc(int port, enum cc_mode mode, int lines) { H.mode[port] = mode; H.lines[port] = lines; }
void hal_phy_line(int port, int line) { (void)port; (void)line; }
bool hal_tx(int port, int sop, const uint8_t *f, int len) { return transmit(port, true, sop, f, len); }

void hal_tx_hard_reset(int port)
{
    wire[port].busy = false;
    if (port == CHARGER && C.on)
        charger_hard_reset();
    if (port == LAPTOP && L.attached && o.laptop_pd)
        laptop_hard_reset();
}

int hal_cc_level(int port, int line)
{
    bool on = H.lines[port] >> (line - 1) & 1, source = H.mode[port] == CC_RP;
    if (port == CHARGER)
        return on && !source && C.plugged && line == 2 ? RD_RP_3A : RD_OPEN;
    bool here = L.plugged && line == L.line;
    if (source)
        return here && !lap.source ? RP_RD : RP_OPEN;
    return here && lap.source ? RD_RP_3A : RD_OPEN;
}

void hal_laptop_power(bool gate, int vconn, bool discharge)
{
    H.gate = gate;
    H.vconn = vconn;
    H.discharge = discharge;
    if (vconn && vconn == L.line && L.attached)
        fail("VCONN on the CC line");
}

int hal_laptop_fault(void) { return fault; }
int hal_vbus_mv(int port) { return port == CHARGER ? C.v : vup; }

static double load_watts(void)
{
    return 2 + (o.hub_watts - 2) * (4 - __builtin_popcount(H.off)) / 4;
}

int hal_hub_ma(int port)
{
    bool charger = C.v > 4400;
    double v = port == CHARGER ? C.v : vup;
    return charger == (port == CHARGER) && v > 4000 ? load_watts() * 1e6 / v : 0;
}

int hal_laptop_ma(void) { return H.gate && L.contract ? L.ma : 0; }
void hal_mux_cc1(bool on) { H.mux = on; }
void hal_hub_vbus_det(bool on) { det_drops += H.det && !on; H.det = on; }
void hal_ports_off(unsigned mask) { H.off = mask; }
void hal_led(bool on) { H.led = on; }

void hal_wait(void)
{
    now += STEP_US;
    if (now >= (uint64_t)o.charger_at * 1000)
        C.plugged = true;
    if (now >= (uint64_t)o.laptop_at * 1000)
        L.plugged = true;
    wire_step(LAPTOP);
    wire_step(CHARGER);
    charger_step();
    laptop_step();
    peer_step(&cable);

    if (H.gate && L.vbus)
        fail("both sides drive the laptop VBUS");
    if (H.gate)
        vup = C.v;
    else if (L.vbus)
        vup = 5000;
    else
        vup *= H.discharge ? 0.98 : 0.9995;
    if (H.gate && vup > 5600 && !L.contract && !L.asked && L.attached && now - L.reset_at > 60000)
        fail("more than 5 V without a contract");
    if (H.gate && L.contract && C.contract) {
        double total = hal_laptop_ma() + hal_hub_ma(CHARGER);
        static uint64_t ok_at;
        if (total <= (charger_caps[C.pos - 1] & 0x3FF) * 10 * 1.1)
            ok_at = now;
        else if (now - ok_at > 1500000) {
            fail("charger overloaded");
            ok_at = now;
        }
    }
}

static void run(int ms)
{
    for (uint64_t end = now + ms * 1000ull; now < end; hal_wait()) {
        bool supply = C.v > 4400 || vup > 4300;
        if (powered && !supply) {
            powered = false;
            brownouts++;
            memset(&H, 0, sizeof H);
            H.mode[LAPTOP] = H.mode[CHARGER] = CC_RD;
            H.lines[LAPTOP] = H.lines[CHARGER] = 3;
            boot_at = NEVER;
        } else if (!powered && supply) {
            if (!boot_at)
                boot_at = now + 20000;
            if (now >= boot_at) {
                powered = true;
                hub_init();
            }
        }
        if (powered)
            hub_poll();
    }
}

static void start(struct options opt)
{
    o = opt;
    if (o.name)
        printf("%s\n", o.name);
    now = 1;
    brownouts = det_drops = fault = 0;
    powered = false;
    boot_at = NEVER;
    vup = 0;
    memset(wire, 0, sizeof wire);
    memset(&C, 0, sizeof C);
    memset(&L, 0, sizeof L);
    memset(&H, 0, sizeof H);
    memset(prl, 0, sizeof prl);
    H.mode[LAPTOP] = H.mode[CHARGER] = CC_RD;
    H.lines[LAPTOP] = H.lines[CHARGER] = 3;
    L.line = 1 + rand() % 2;
    chg = (struct peer){.port = CHARGER, .source = true, .dfp = true, .rev = o.rev, .on_msg = charger_msg};
    lap = (struct peer){.port = LAPTOP, .rev = o.rev, .on_msg = laptop_msg};
    cable = (struct peer){.port = LAPTOP, .sop = SOP1, .rev = PD3, .on_msg = cable_msg, .rx_id = -1};
    const int mv[] = {5000, 9000, 12000, 15000, 20000};
    for (int i = 0; i < 5; i++)
        charger_caps[i] = FIXED(mv[i], i == 4 ? o.charger_ma : 3000);
}

#define CHECK(x) do { if (!(x)) { fail(#x); printf("  states: laptop %d charger %d, contract %d mV %d mA, policy %d\n", hub.port[0].state, hub.port[1].state, L.mv, L.ma, hub.policy); } } while (0)

static bool charging(int mv, int ma_min, int ma_max)
{
    return L.contract && !lap.source && L.mv == mv && L.ma >= ma_min && L.ma <= ma_max && lap.dfp && H.det && H.mux == (L.line == 1);
}

int main(int argc, char **argv)
{
    enum { LATER = 1 << 30 };
    (void)argv;
    verbose = argc > 1;
    const struct options good = {.laptop_pd = true, .pr_swap = true, .dr_swap = true, .vconn_swap = true, .cable_ma = 5000, .charger_ma = 5000, .rev = PD3, .hub_watts = 3};
    struct options t;

    t = good; t.name = "Charger, then laptop, 5 A cable"; t.laptop_at = 2000;
    start(t); run(6000);
    CHECK(charging(20000, 4700, 4750)); CHECK(H.led); CHECK(brownouts == 0);

    t.name = "Charger, then laptop, 3 A cable"; t.cable_ma = 3000;
    start(t); run(6000);
    CHECK(charging(20000, 3000, 3000));

    t.name = "Charger, then laptop, cable without e-marker"; t.cable_ma = 0;
    start(t); run(6000);
    CHECK(charging(20000, 3000, 3000));

    t = good; t.name = "Laptop, then 100 W charger: data stays up"; t.charger_at = 3000;
    start(t); run(2900);
    CHECK(H.det && lap.dfp && lap.source && L.contract);
    det_drops = 0;
    run(5000);
    CHECK(charging(20000, 4700, 4750)); CHECK(det_drops == 0); CHECK(brownouts == 0);

    t.name = "Laptop, then charger, VCONN_Swap refused"; t.vconn_swap = false;
    start(t); run(8000);
    CHECK(charging(20000, 3000, 3000));

    t = good; t.name = "Laptop, then charger, PR_Swap refused"; t.charger_at = 3000; t.pr_swap = false;
    start(t); run(9000);
    CHECK(charging(20000, 4700, 4750));

    t.name = "PR_Swap and DR_Swap refused: data only"; t.dr_swap = false;
    start(t); run(12000);
    CHECK(lap.source && lap.dfp && H.det && L.vbus && !H.gate);

    t = good; t.name = "PD 2.0 charger and laptop, 65 W"; t.rev = PD2; t.charger_ma = 3250; t.laptop_at = 1000;
    start(t); run(6000);
    CHECK(charging(20000, 2990, 3000));

    t = good; t.name = "Laptop without PD, no charger"; t.laptop_pd = false; t.charger_at = LATER;
    start(t); run(8000);
    CHECK(H.det && L.vbus && !H.gate && det_drops == 0);

    t = good; t.name = "Laptop without PD, with charger: data only"; t.laptop_pd = false; t.laptop_at = 1000;
    start(t); run(15000);
    CHECK(H.det && lap.source && !H.gate);

    t = good; t.name = "Heavy hub load: laptop is offered less"; t.hub_watts = 40; t.laptop_at = 2000;
    start(t); run(15000);
    CHECK(charging(20000, 2700, 3000)); CHECK(H.off == 0);
    o.hub_watts = 3; run(12000);
    CHECK(charging(20000, 4700, 4750));

    t = good; t.name = "Overload on laptop power: ports are shed"; t.hub_watts = 25; t.charger_at = LATER;
    start(t); run(6000);
    CHECK(H.off != 0 && load_watts() < 16.6 && H.det);

    t = good; t.name = "Laptop unplugged and replugged"; t.laptop_at = 1000;
    start(t); run(5000);
    CHECK(charging(20000, 4700, 4750));
    o.laptop_at = LATER; L.plugged = false; run(1500);
    CHECK(!H.gate && vup < 1000 && C.v < 5500 && !H.det);
    L.line = 3 - L.line; o.laptop_at = 0; run(4000);
    CHECK(charging(20000, 4700, 4750));

    t = good; t.name = "Charger unplugged while charging: hub restarts on laptop power"; t.laptop_at = 1000;
    start(t); run(5000);
    o.charger_at = LATER; C.plugged = false; run(5000);
    CHECK(H.det && lap.source && L.vbus && lap.dfp);

    t = good; t.name = "Laptop sends a hard reset while charging"; t.laptop_at = 1000;
    start(t); run(5000);
    laptop_hard_reset(); prl_on_hard_reset(LAPTOP); run(5000);
    CHECK(charging(20000, 4700, 4750));

    t.name = "Charger lowers its offer while charging";
    start(t); run(5000);
    charger_caps[4] = FIXED(20000, 3000); post(&chg, 0, M_SOURCE_CAPS, charger_caps, 5); run(3000);
    CHECK(charging(20000, 2700, 2750));

    t.name = "Protection chip trips: charging stops, data stays";
    start(t); run(5000);
    fault = FAULT_VBUS; run(100); fault = 0; run(6000);
    CHECK(H.det && lap.source && !H.gate && lap.dfp);

    printf("400 random runs with 5%% of frames lost\n");
    int slow = 0;
    for (int seed = 0; seed < 400; seed++) {
        srand(seed);
        t = good; t.loss = 5; t.rev = seed & 1 ? PD2 : PD3; t.pr_swap = seed & 2; t.laptop_at = rand() % 4000; t.charger_at = rand() % 4000;
        start(t); run(20000);
        if (!charging(20000, 3000, 4750)) {
            slow++;
            printf("  seed %d not charging: laptop %d charger %d policy %d\n", seed, hub.port[0].state, hub.port[1].state, hub.policy);
        }
    }
    CHECK(slow == 0);
    printf(failures ? "%d failures\n" : "all passed\n", failures);
    return failures != 0;
}

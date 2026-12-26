/* USB Power Delivery protocol and power policy for the hub.
 *
 * J1 (CHG) is always a sink. J2 (UP) starts as a sink, so the hub runs from the laptop's 5 V. When a charger with a
 * 9-20 V contract is present and the 5.1 V buck is up, J2 re-attaches as a 3 A source, offers the charger's fixed
 * voltages less a hub reserve, and swaps the data role so the laptop is the USB host.
 * SW_HV (charger to laptop) and SW_SRC5 (5 V to laptop) are never on together: every change goes through path(). */
#include <string.h>
#include "pd.h"

enum { C_GOODCRC = 1, C_ACCEPT = 3, C_REJECT = 4, C_PING = 5, C_PS_RDY = 6, C_GET_SRC = 7, C_GET_SNK = 8, C_DR_SWAP = 9,
       C_PR_SWAP = 10, C_VCONN_SWAP = 11, C_WAIT = 12, C_SOFT_RESET = 13, C_NOT_SUPPORTED = 16 };
enum { D_SRC_CAPS = 1, D_REQUEST = 2, D_VDM = 15 };
#define EXT 0x40                                 /* internal marker: extended message */
#define DATA(t) (0x20 | (t))                     /* internal marker: data message */

/* timers, ms (USB PD r3.1 table 6-68 and Type-C r2.x table 4-29..31, middle of the allowed range) */
#define T_CC_DEBOUNCE 120
#define T_PD_DEBOUNCE 15
#define T_SENDER_RESPONSE 28
#define T_SINK_WAIT_CAP 465
#define T_PS_TRANSITION 500
#define T_SEND_CAPS 150
#define T_SRC_RECOVER 800
#define T_SAFE0 650
#define T_REATTACH 300
#define T_RECEIVE_US 1100

#define RESERVE_MW 5000                          /* smallest share of the charger kept for the hub itself */
#define V5_MIN 4000

enum st { OFF, UNATT, DEBOUNCE, SNK_WAIT_CAPS, SNK_WAIT_ACCEPT, SNK_TRANS, SNK_READY, SNK_NOPD, SNK_HR,
          SRC_VBUS_ON, SRC_CABLE, SRC_CABLE_WAIT, SRC_CAPS, SRC_WAIT_REQ, SRC_MOVE, SRC_READY, SRC_SWAP_WAIT, SRC_HR, SRC_HR_OFF, SOFT_WAIT };
enum txs { TX_IDLE, TX_WAIT_OK, TX_SENDING, TX_WAIT_CRC, TX_FAILED };

struct msg { uint8_t sop, type, n; uint16_t hdr; uint32_t obj[7]; };
struct port {
    enum st st, after; uint32_t t0;
    bool src, dfp, explicit_; int rev, cc, hr_count, tries;
    int8_t rx_id[NSOP]; uint8_t tx_id[NSOP];
    volatile uint8_t q_in, q_out; struct msg q[4];
    volatile enum txs tx; uint8_t txb[30], txn, txsop, retry; uint32_t tx_us, tx_ms;
    volatile bool crc_ok, hr_seen; bool ams; volatile uint8_t crc_id;
    int mv, ma, new_mv, new_ma;                  /* contract, and the one being made */
    uint32_t caps[7]; int ncaps; uint32_t t_det;
};
static struct port P[NPORT];

/* power path to the laptop */
static enum { PW_OFF, PW_WAIT_CHG, PW_BREAK, PW_MAKE, PW_ON, PW_FAIL } pw;
static int pw_mv; static uint32_t pw_t; static bool pw_hv;
static int want_chg_mv, best_mv, cable_ma, reserve_mw, reserve_sent_mw;
static uint32_t t_sup, t_over, t_hub, t_fault, t_dr, t_buck; static int hub_mw, dr_tries, caps_sent;
static bool usb_on, hub_mode, buck_on, fault_latched; static uint32_t hub_rst;

static uint32_t since(uint32_t t) { return hal_ms() - t; }
static void go(struct port *p, enum st s) { p->st = s; p->t0 = hal_ms(); }
static int id(struct port *p) { return (int)(p - P); }

/* ------------------------------------------------------------------ protocol layer */
static void prl_reset(struct port *p)
{
    hal_lock();
    p->rx_id[0] = p->rx_id[1] = -1; p->tx_id[0] = p->tx_id[1] = 0; p->q_in = p->q_out = 0; p->tx = TX_IDLE; p->crc_ok = false;
    hal_unlock();
}

/* runs in interrupt context: acknowledge at once, drop repeats, queue the rest */
void pd_rx_isr(int port, int sop, const uint8_t *d, int n)
{
    struct port *p = &P[port];
    if (n < 2 || sop >= NSOP) return;
    uint16_t h = d[0] | d[1] << 8; int mid = h >> 9 & 7, no = h >> 12 & 7;
    bool ext = h >> 15;
    if ((!ext && n < 2 + 4 * no) || (sop == SOP1 && !(h >> 8 & 1))) return;
    if (!ext && no == 0 && (h & 31) == C_GOODCRC) { p->crc_id = mid | sop << 4; p->crc_ok = true; return; }
    if (sop == SOP && ((h >> 8 & 1) == p->src)) return;       /* not from a port with the opposite power role */
    uint16_t g = C_GOODCRC | (p->rev - 1) << 6 | mid << 9 | (sop == SOP ? p->src << 8 | p->dfp << 5 : 0);
    uint8_t b[2] = { g & 255, g >> 8 };
    bool acked = p->crc_ok && p->crc_id == (p->tx_id[p->txsop] | p->txsop << 4);
    if (p->tx == TX_SENDING || (p->tx == TX_WAIT_CRC && !acked)) p->tx = TX_FAILED;   /* the partner spoke first */
    hal_tx(port, sop, b, 2);
    bool soft = !ext && no == 0 && (h & 31) == C_SOFT_RESET;
    if (soft) p->rx_id[sop] = -1;
    if (p->rx_id[sop] == mid) return;
    p->rx_id[sop] = mid;
    if ((uint8_t)(p->q_in - p->q_out) >= 4) return;
    struct msg *m = &p->q[p->q_in & 3];
    m->sop = sop; m->hdr = h; m->n = ext ? 0 : no; m->type = (h & 31) | (ext ? EXT : no ? 0x20 : 0);
    for (int i = 0; i < m->n; i++) m->obj[i] = d[2 + 4 * i] | d[3 + 4 * i] << 8 | d[4 + 4 * i] << 16 | (uint32_t)d[5 + 4 * i] << 24;
    p->q_in++;
}
void pd_hard_reset_isr(int port) { P[port].hr_seen = true; }
void pd_tx_done_isr(int port, bool sent)
{
    struct port *p = &P[port];
    if (p->tx == TX_SENDING) { p->tx = TX_WAIT_CRC; p->tx_us = hal_us() - (sent ? 0 : T_RECEIVE_US); }
}

static void tx_start(struct port *p)
{
    hal_lock();
    p->crc_ok = false; p->tx = TX_SENDING; p->tx_us = hal_us();
    hal_tx(id(p), p->txsop, p->txb, p->txn);
    hal_unlock();
}
/* send, then continue in state `after` once acknowledged */
static void snd(struct port *p, int sop, int type, int n, const uint32_t *o, enum st after)
{
    uint16_t h = (type & 31) | (p->rev - 1) << 6 | p->tx_id[sop] << 9 | n << 12 | (sop == SOP ? p->src << 8 | p->dfp << 5 : 0);
    p->txb[0] = h; p->txb[1] = h >> 8;
    for (int i = 0; i < n; i++) for (int k = 0; k < 4; k++) p->txb[2 + 4 * i + k] = o[i] >> 8 * k;
    p->txn = 2 + 4 * n; p->txsop = sop; p->retry = p->rev > 2 ? 2 : 3; p->after = after; p->tx_ms = hal_ms();
    p->tx = TX_WAIT_OK;
}
#define CTRL(p, t, a) snd(p, SOP, t, 0, 0, a)

/* true while a message is on its way; a failed one leaves TX_FAILED for the caller */
static bool tx_run(struct port *p)
{
    if ((p->tx == TX_WAIT_OK || p->tx == TX_WAIT_CRC) && hal_tx_busy(id(p))) return true;     /* our GoodCRC is still going out */
    switch (p->tx) {
    case TX_WAIT_OK:                             /* PD3 sink: start a sequence only while the source shows Rp 3 A */
        if (p->ams && !p->src && p->rev > 2 && p->cc && hal_cc_level(id(p), p->cc) < 3 && since(p->tx_ms) < 200) return true;
        p->ams = false; tx_start(p); return true;
    case TX_SENDING:
        if (hal_us() - p->tx_us > 5000) { p->tx = TX_WAIT_CRC; p->tx_us = hal_us() - T_RECEIVE_US; }
        return true;
    case TX_WAIT_CRC:
        if (p->crc_ok && p->crc_id == (p->tx_id[p->txsop] | p->txsop << 4)) {
            p->tx_id[p->txsop] = (p->tx_id[p->txsop] + 1) & 7; p->crc_ok = false; p->tx = TX_IDLE; go(p, p->after); return false;
        }
        if (hal_us() - p->tx_us < T_RECEIVE_US) return true;
        if (p->retry--) tx_start(p);
        else { p->tx = TX_FAILED; p->tx_id[p->txsop] = (p->tx_id[p->txsop] + 1) & 7; return false; }
        return true;
    default: return false;
    }
}

/* ------------------------------------------------------------------ power path */
static void path(bool hv, bool v5)
{
    if (!hv) hal_sw(SW_HV, false);
    if (!v5) hal_sw(SW_SRC5, false);
    if (hv && !v5) hal_sw(SW_HV, true);
    if (v5 && !hv) hal_sw(SW_SRC5, true);
}
static void pw_off(void) { path(false, false); pw = PW_OFF; pw_hv = false; hal_sw(SW_DISCH, true); }
static void pw_set(int mv)
{
    pw_mv = mv; pw_t = hal_ms();
    if (mv > 5500) { want_chg_mv = mv; pw = PW_WAIT_CHG; } else pw = PW_BREAK;
}
static void pw_run(void)
{
    int v = hal_sense(V_UP);
    struct port *c = &P[CHG];
    switch (pw) {
    case PW_WAIT_CHG:                            /* the charger moves first; SW_HV may stay on meanwhile */
        if (c->st == SNK_READY && c->tx == TX_IDLE && c->mv == pw_mv && want_chg_mv == pw_mv) {
            if (pw_hv) { pw = PW_MAKE; pw_t = hal_ms(); break; }
            path(false, false); path(true, false); pw_hv = true; pw = PW_MAKE; pw_t = hal_ms();
        } else if (since(pw_t) > 420) pw = PW_FAIL;
        break;
    case PW_BREAK:                               /* down to 5 V: open, discharge, close the 5 V switch */
        path(false, false); pw_hv = false;
        if (v > 5400 && since(pw_t) < 250) { hal_sw(SW_DISCH, true); break; }
        if (v > 5400) { pw = PW_FAIL; break; }
        hal_sw(SW_DISCH, false); path(false, true); pw = PW_MAKE; pw_t = hal_ms();
        break;
    case PW_MAKE:
        if (v > pw_mv * 93 / 100 && v < pw_mv * 107 / 100 && hal_good(pw_hv ? PG_HV : PG_SRC5)) pw = PW_ON;
        else if (since(pw_t) > 250) pw = PW_FAIL;
        break;
    default: break;
    }
}

/* ------------------------------------------------------------------ USB data connection */
static void usb_connect(bool on, int cc)
{
    if (on == usb_on) return;
    usb_on = on;
    if (on) hal_sw(SW_MUX_CC1, cc == 1);
    hal_sw(SW_MUX_ON, on); hal_sw(SW_VBUS_DET, on);
}

/* ------------------------------------------------------------------ shared policy */
static bool charger_good(void) { return P[CHG].explicit_ && best_mv >= 9000 && buck_on && hal_good(PG_BUCK) && since(t_buck) > 60; }

static void detach(struct port *p)
{
    int i = id(p);
    hal_rx(i, false, 0); prl_reset(p);
    p->explicit_ = false; p->mv = p->ma = p->ncaps = 0; p->rev = 3; p->cc = 0; p->hr_count = 0; p->tries = 0; p->hr_seen = false;
    if (i == UP) {
        usb_connect(false, 0); pw_off(); cable_ma = 3000; want_chg_mv = best_mv; dr_tries = 0;
        hal_sw(SW_VCONN1, false); hal_sw(SW_VCONN2, false); hal_sw(SW_VCONN, false);
        p->src = p->dfp = hub_mode;
        if (hub_mode) hal_rp_ng(i, false);
        else hal_sw(SW_DISCH, false);
    } else { p->src = p->dfp = false; best_mv = want_chg_mv = 0; }
    hal_cc(i, p->src ? CC_RP : CC_RD, 0);
    go(p, UNATT);
}

static void hard_reset(struct port *p, bool send)
{
    int i = id(p);
    if (send) { hal_tx_hard_reset(i); p->hr_count++; }
    prl_reset(p); p->explicit_ = false; p->hr_seen = false; p->rev = 3;
    if (i == UP && p->src) { usb_connect(false, 0); p->dfp = true; go(p, SRC_HR); }
    else {
        if (i == UP) { p->dfp = false; }
        else { hal_sw(SW_HV, false); if (pw_hv) pw = PW_FAIL; best_mv = 0; }
        p->mv = 0; go(p, SNK_HR);
    }
}

static int fixed_mv(uint32_t o) { return (o >> 30) ? 0 : (int)(o >> 10 & 0x3ff) * 50; }
static int fixed_ma(uint32_t o) { return (int)(o & 0x3ff) * 10; }

static int pick(struct port *p, int mv)
{
    for (int i = 0; i < p->ncaps; i++) if (fixed_mv(p->caps[i]) == mv) return i;
    return -1;
}
static void request(struct port *p, int mv)
{
    int k = pick(p, mv); if (k < 0) { k = 0; mv = 5000; }
    int ma = fixed_ma(p->caps[k]);
    if (id(p) == CHG && ma > 5000) ma = 5000;
    if (id(p) == UP && ma > 3000) ma = 3000;
    p->new_mv = mv; p->new_ma = ma;
    uint32_t o = (uint32_t)(k + 1) << 28 | 1u << 25 | 1u << 24 | (ma / 10) << 10 | (ma / 10);   /* USB comm capable, no suspend */
    snd(p, SOP, D_REQUEST, 1, &o, SNK_WAIT_ACCEPT);
}
static void take_caps(struct port *p, struct msg *m)
{
    int r = (m->hdr >> 6 & 3) + 1; if (r < 2) r = 2;
    if (r < p->rev) p->rev = r;
    p->ncaps = m->n; memcpy(p->caps, m->obj, 4 * m->n);
    if (id(p) == UP) { request(p, 5000); return; }
    best_mv = 5000;
    for (int i = 0; i < p->ncaps; i++) {         /* highest fixed voltage the hub can take */
        int v = fixed_mv(p->caps[i]);
        if (v > best_mv && v <= 20000) best_mv = v;
    }
    if (pick(p, want_chg_mv) < 0 || want_chg_mv < 9000 || !P[UP].explicit_) want_chg_mv = best_mv;
    request(p, want_chg_mv);
}

/* the charger's power at mv that may be passed on, mA */
static int offer_ma(int mv)
{
    int k = pick(&P[CHG], mv); if (k < 0) return 0;
    int ma = fixed_ma(P[CHG].caps[k]) - (reserve_mw * 1000 + mv - 1) / mv;
    if (ma > cable_ma) ma = cable_ma;
    if (ma > 5000) ma = 5000;
    return ma < 0 ? 0 : ma / 50 * 50;
}
static int src_caps(uint32_t *o)
{
    int n = 1;
    o[0] = 1u << 27 | 1u << 26 | 1u << 25 | (5000 / 50) << 10 | 300;    /* 5 V 3 A, unconstrained, USB, dual-role data */
    for (int i = 0; i < P[CHG].ncaps && n < 7; i++) {
        int v = fixed_mv(P[CHG].caps[i]), ma;
        if (v >= 9000 && v <= 20000 && (ma = offer_ma(v)) >= 500) o[n++] = (uint32_t)(v / 50) << 10 | ma / 10;
    }
    reserve_sent_mw = reserve_mw;
    return n;
}
static uint32_t sent[7]; static int nsent;       /* what the laptop was last offered */
static void send_caps(struct port *p)
{
    uint32_t *o = sent; int n = nsent = src_caps(o);
    if (p->rev > 2) hal_rp_ng(UP, true);
    snd(p, SOP, D_SRC_CAPS, n, o, SRC_WAIT_REQ);
}
static bool check_request(struct port *p, struct msg *m)
{
    uint32_t *o = sent; int n = nsent, k = (int)(m->obj[0] >> 28) - 1, ma = (int)(m->obj[0] >> 10 & 0x3ff) * 10;
    if (k < 0 || k >= n || ma > fixed_ma(o[k])) return false;
    p->new_mv = fixed_mv(o[k]); p->new_ma = ma;
    return true;
}
static void refuse(struct port *p, enum st s) { CTRL(p, p->rev > 2 ? C_NOT_SUPPORTED : C_REJECT, s); }

/* requests either role may receive while a contract stands; false if not handled */
static bool common(struct port *p, struct msg *m, enum st s)
{
    static const uint32_t snk = 1u << 26 | 1u << 25 | 100u << 10 | 300;  /* 5 V 3 A; USB, dual-role data */
    switch (m->type) {
    case C_SOFT_RESET: { hal_lock(); p->tx_id[0] = 0; p->tx = TX_IDLE; hal_unlock();
        CTRL(p, C_ACCEPT, p->src ? SRC_CAPS : SNK_WAIT_CAPS); caps_sent = 0; return true; }
    case C_GET_SNK: snd(p, SOP, D_SRC_CAPS + 3, 1, &snk, s); return true;      /* Sink_Capabilities = 4 */
    case C_PR_SWAP: case C_VCONN_SWAP: CTRL(p, C_REJECT, s); return true;
    case DATA(D_VDM):
        if (!(m->obj[0] >> 15 & 1)) { if (p->rev > 2) refuse(p, s); return true; }
        if ((m->obj[0] >> 6 & 3) == 0 && p->rev > 2) {                         /* no alternate modes: NAK */
            uint32_t o = (m->obj[0] & ~0xc0u) | 2u << 6; snd(p, SOP, D_VDM, 1, &o, s);
        }
        return true;
    case C_PING: case C_ACCEPT: case C_REJECT: case C_WAIT: case C_PS_RDY: case C_NOT_SUPPORTED: case DATA(3): return true;
    default: refuse(p, s); return true;
    }
}

/* ------------------------------------------------------------------ attach detection */
static int attached_cc(int i, bool src)
{
    int a = hal_cc_level(i, 1), b = hal_cc_level(i, 2);
    if (src) return (a == 1 && b != 1) ? 1 : (b == 1 && a != 1) ? 2 : 0;       /* Rd on exactly one line */
    return (a && !b) ? 1 : (b && !a) ? 2 : (a && b) ? (a >= b ? 1 : 2) : 0;
}
static bool vbus_present(int i) { return hal_sense(i == CHG ? V_CHG : V_UP) > V5_MIN; }

static void run_unattached(struct port *p)
{
    int i = id(p), cc = attached_cc(i, p->src);
    bool ok = cc && (p->src ? hal_sense(V_UP) < 800 : vbus_present(i));
    if (i == UP && p->src && !charger_good()) ok = false;
    if (p->st == UNATT) { if (ok) { p->cc = cc; go(p, DEBOUNCE); } return; }
    if (!ok || cc != p->cc) { p->cc = 0; go(p, UNATT); return; }
    if (since(p->t0) < T_CC_DEBOUNCE) return;
    prl_reset(p); p->rev = 3; p->hr_seen = false;
    if (p->src) {
        int other = 3 - cc;
        bool ra = hal_cc_level(i, other) == 0;
        hal_sw(SW_DISCH, false); hal_cc(i, CC_RP, cc);
        cable_ma = 3000;
        if (ra) { hal_sw(SW_VCONN, true); hal_sw(other == 1 ? SW_VCONN1 : SW_VCONN2, true); }
        p->tries = ra ? 0 : 99; pw_set(5000); hal_rx(i, true, cc); go(p, SRC_VBUS_ON);
    } else {
        hal_rx(i, true, cc);
        if (i == UP) usb_connect(true, cc);
        go(p, SNK_WAIT_CAPS);
    }
}

/* ------------------------------------------------------------------ sink */
static void run_sink(struct port *p, struct msg *m)
{
    int i = id(p);
    if (p->st == SNK_HR) {                       /* VBUS falls and returns; then expect capabilities again */
        if ((since(p->t0) > 700 && vbus_present(i)) || since(p->t0) > 1900) {
            if (vbus_present(i)) { prl_reset(p); hal_rx(i, true, p->cc); go(p, SNK_WAIT_CAPS); } else detach(p);
        }
        return;
    }
    if (!vbus_present(i)) { if (since(p->t_det) > 20) { detach(p); return; } } else p->t_det = hal_ms();
    if (p->hr_seen) { hard_reset(p, false); return; }
    if (tx_run(p)) return;
    if (p->tx == TX_FAILED) {
        p->tx = TX_IDLE;
        if (!m) { if (p->st == SOFT_WAIT) hard_reset(p, true); else { p->tx_id[0] = 0; p->rx_id[0] = -1; CTRL(p, C_SOFT_RESET, SOFT_WAIT); p->st = SOFT_WAIT; } return; }
    }
    if (m && m->type == DATA(D_SRC_CAPS)) { take_caps(p, m); return; }
    switch (p->st) {
    case SNK_WAIT_CAPS:
        if (m && m->type == C_SOFT_RESET) { common(p, m, SNK_WAIT_CAPS); return; }
        if (since(p->t0) > T_SINK_WAIT_CAP) { if (p->hr_count < 2 && i == CHG) hard_reset(p, true); else go(p, SNK_NOPD); }
        break;
    case SNK_WAIT_ACCEPT:
        if (m) {
            if (m->type == C_ACCEPT) go(p, SNK_TRANS);
            else if (m->type == C_REJECT || m->type == C_WAIT) {
                if (i == CHG) want_chg_mv = p->explicit_ ? p->mv : best_mv;
                go(p, p->explicit_ ? SNK_READY : SNK_WAIT_CAPS);
            } else common(p, m, SNK_WAIT_ACCEPT);
        } else if (since(p->t0) > T_SENDER_RESPONSE) hard_reset(p, true);
        break;
    case SNK_TRANS:
        if (m && m->type == C_PS_RDY) { p->mv = p->new_mv; p->ma = p->new_ma; p->explicit_ = true; p->hr_count = 0; go(p, SNK_READY); }
        else if (since(p->t0) > T_PS_TRANSITION) hard_reset(p, true);
        break;
    case SNK_READY:
        if (m) {
            if (m->type == C_DR_SWAP) CTRL(p, i == CHG ? C_REJECT : p->dfp ? C_ACCEPT : C_REJECT, SNK_READY);
            else common(p, m, SNK_READY);
        } else if (i == CHG && want_chg_mv && want_chg_mv != p->mv && pick(p, want_chg_mv) >= 0) { request(p, want_chg_mv); p->ams = true; }
        break;
    case SNK_NOPD:
        if (m) common(p, m, SNK_NOPD);
        break;
    case SOFT_WAIT:
        if (m && m->type == C_ACCEPT) go(p, SNK_WAIT_CAPS);
        else if (since(p->t0) > T_SENDER_RESPONSE) hard_reset(p, true);
        break;
    default: break;
    }
}

/* ------------------------------------------------------------------ source (laptop port) */
static void run_source(struct port *p, struct msg *m)
{
    if (p->st != SRC_HR && p->st != SRC_HR_OFF) {
        if (hal_cc_level(UP, p->cc) != 1) { if (since(p->t_det) > T_PD_DEBOUNCE) { detach(p); return; } } else p->t_det = hal_ms();
        if (p->hr_seen) { hard_reset(p, false); return; }
        if (pw == PW_FAIL) { hard_reset(p, true); return; }
    }
    if (tx_run(p)) return;
    if (p->tx == TX_FAILED) {
        p->tx = TX_IDLE;
        if (!m) switch (p->st) {
        case SRC_CABLE: go(p, SRC_CABLE_WAIT); p->t0 -= 50; break;             /* no answer from the cable */
        case SRC_CAPS: if (!p->explicit_) { go(p, SRC_CAPS); return; }         /* no PD partner yet: keep trying */
            /* fall through */
        default:
            if (p->st == SOFT_WAIT) hard_reset(p, true);
            else { p->tx_id[0] = 0; p->rx_id[0] = -1; CTRL(p, C_SOFT_RESET, SOFT_WAIT); p->st = SOFT_WAIT; }
            return;
        }
    }
    if (m && m->sop == SOP && m->type == C_SOFT_RESET) { common(p, m, p->st); return; }
    switch (p->st) {
    case SRC_VBUS_ON:
        if (pw == PW_ON && since(p->t0) > 60) { caps_sent = 0; go(p, SRC_CABLE); }
        break;
    case SRC_CABLE: {                            /* Discover Identity to the cable plug */
        if (p->tries >= 6) { go(p, SRC_CAPS); p->t0 -= T_SEND_CAPS; break; }
        if (p->tries && since(p->t0) < 45) break;
        p->tries++; uint32_t o = 0xff00u << 16 | 1u << 15 | 1u << 13 | 1;
        snd(p, SOP1, D_VDM, 1, &o, SRC_CABLE_WAIT); break; }
    case SRC_CABLE_WAIT:
        if (m && m->sop == SOP1 && m->type == DATA(D_VDM)) {
            if ((m->obj[0] >> 6 & 3) == 1 && m->n >= 5 && (m->obj[4] >> 5 & 3) == 2) cable_ma = 5000;   /* cable VDO: 5 A */
            p->tries = 99; go(p, SRC_CABLE);
        } else if (since(p->t0) > 30) go(p, SRC_CABLE);
        break;
    case SRC_CAPS:
        if (since(p->t0) >= T_SEND_CAPS || p->explicit_) { caps_sent++; send_caps(p); }
        break;
    case SRC_WAIT_REQ:
    case SRC_READY:
        if (m && m->type == DATA(D_REQUEST)) {
            int r = (m->hdr >> 6 & 3) + 1; if (r < 2) r = 2;
            if (r < p->rev) p->rev = r;
            if (check_request(p, m)) CTRL(p, C_ACCEPT, SRC_MOVE);
            else { hal_rp_ng(UP, false); CTRL(p, C_REJECT, p->explicit_ ? SRC_READY : SRC_WAIT_REQ); }
            break;
        }
        if (p->st == SRC_WAIT_REQ) { if (since(p->t0) > T_SENDER_RESPONSE) hard_reset(p, true); break; }
        if (m) {
            if (m->type == C_GET_SRC) send_caps(p);
            else if (m->type == C_DR_SWAP) { if (p->dfp) { CTRL(p, C_ACCEPT, SRC_SWAP_WAIT); p->tries = 1; } else CTRL(p, C_REJECT, SRC_READY); }
            else common(p, m, SRC_READY);
            break;
        }
        hal_rp_ng(UP, false);
        if (p->dfp && dr_tries < 10 && since(t_dr) > 200u + 100u * dr_tries && since(p->t0) > 20) {
            t_dr = hal_ms(); dr_tries++; p->tries = 0;
            if (p->rev > 2) hal_rp_ng(UP, true);
            CTRL(p, C_DR_SWAP, SRC_SWAP_WAIT); break;                          /* the laptop must be the host */
        }
        if (since(p->t0) > 500 && (reserve_mw - reserve_sent_mw > 1500 || (reserve_sent_mw - reserve_mw > 4000 && since(p->t0) > 10000))) send_caps(p);
        break;
    case SRC_MOVE:
        if (p->new_mv == p->mv && p->explicit_ && pw == PW_ON) { p->ma = p->new_ma; if (since(p->t0) > 5) CTRL(p, C_PS_RDY, SRC_READY); break; }
        if (since(p->t0) < 28) break;            /* tSrcTransition: the sink lowers its load first */
        if (pw == PW_ON && pw_mv != p->new_mv) { pw_set(p->new_mv); break; }
        if (pw == PW_ON) { p->mv = p->new_mv; p->ma = p->new_ma; p->explicit_ = true; p->hr_count = 0; CTRL(p, C_PS_RDY, SRC_READY); }
        break;
    case SRC_SWAP_WAIT:                          /* tries==1: we accepted, the role changes now */
        if (p->tries == 1 || (m && m->type == C_ACCEPT)) { p->tries = 0; p->dfp = false; usb_connect(true, p->cc); go(p, SRC_READY); }
        else if (m && (m->type == C_REJECT || m->type == C_WAIT || m->type == C_NOT_SUPPORTED)) go(p, SRC_READY);
        else if (since(p->t0) > T_SENDER_RESPONSE) go(p, SRC_READY);
        break;
    case SOFT_WAIT:
        if (m && m->type == C_ACCEPT) { go(p, SRC_CAPS); }
        else if (since(p->t0) > T_SENDER_RESPONSE) hard_reset(p, true);
        break;
    case SRC_HR:                                 /* tPSHardReset, then VBUS off, to 0 V, and back */
        if (since(p->t0) > 30) { pw_off(); hal_sw(SW_VCONN1, false); hal_sw(SW_VCONN2, false); want_chg_mv = best_mv; go(p, SRC_HR_OFF); }
        break;
    case SRC_HR_OFF:
        if (hal_sense(V_UP) > 800 && since(p->t0) < T_SAFE0 + T_SRC_RECOVER) break;
        if (since(p->t0) > T_SRC_RECOVER) detach(p);   /* re-attach from the start: safest after any fault */
        break;
    default: break;
    }
}

/* ------------------------------------------------------------------ supervision */
static void supervise(void)
{
    struct port *c = &P[CHG], *u = &P[UP];
    /* 5.1 V buck: on with a contract of at least 9 V */
    if (c->explicit_ && c->mv >= 9000 && !buck_on) { buck_on = true; t_buck = hal_ms(); hal_sw(SW_BUCKIN, true); hal_sw(SW_BUCK, true); }
    if (buck_on && !vbus_present(CHG)) { buck_on = false; hal_sw(SW_BUCK, false); hal_sw(SW_BUCKIN, false); }

    /* choose the laptop port's role */
    bool src = charger_good() || (hub_mode && buck_on && c->st != UNATT);
    if (src != hub_mode) {
        hub_mode = src;
        usb_connect(false, 0); hal_rx(UP, false, 0); prl_reset(u); pw_off();
        hal_sw(SW_VCONN1, false); hal_sw(SW_VCONN2, false); hal_sw(SW_VCONN, false);
        hal_sw(SW_SINK, !src);                   /* the buck already holds SYS5V when this opens */
        hal_sw(SW_PORTS_1A5, src);
        hal_sw(SW_HUB_RUN, false); hub_rst = hal_ms() | 1;   /* strap BC_EN is read at reset */
        hal_cc(UP, CC_OPEN, 0); u->explicit_ = false; u->mv = 0; go(u, OFF);
        reserve_mw = RESERVE_MW; hub_mw = 0;
    }
    if (hub_rst && since(hub_rst) > 10) { hub_rst = 0; hal_sw(SW_HUB_RUN, true); }
    if (u->st == OFF && since(u->t0) > T_REATTACH) detach(u);

    if (since(t_sup) < 5) return;
    t_sup = hal_ms();
    int hv = pw_hv ? hal_sense(I_HV) : 0, bi = buck_on ? hal_sense(I_BUCK) : 0;
    /* share of the charger kept for the hub: measured use + 2.5 W, at least RESERVE_MW */
    if (buck_on) {
        hub_mw += ((bi * (c->mv / 100) / 10) - hub_mw) / 16;
        int need = hub_mw + 2500; if (need < RESERVE_MW) need = RESERVE_MW;
        if (need > reserve_mw || need < reserve_mw - 3000) reserve_mw = need;
    }
    /* charger overloaded although the reserve follows the hub's load: cut the laptop off and start again */
    if (c->explicit_ && c->ma && hv + bi > c->ma + c->ma / 20 + 100) {
        if (!t_over) t_over = hal_ms() | 1;
        if (since(t_over) > 1500 && u->src) { t_over = 0; hard_reset(u, true); }
    } else t_over = 0;
    /* a switch that should conduct reports not good: latched eFuse */
    bool bad = (pw == PW_ON && !hal_good(pw_hv ? PG_HV : PG_SRC5)) || (buck_on && since(t_buck) > 100 && !hal_good(PG_BUCKIN)) || !hal_good(OK_TPD) || !hal_good(OK_VCONN);
    if (bad) {
        if (!t_fault) t_fault = hal_ms() | 1;
        if (since(t_fault) > 10 && !fault_latched) {
            fault_latched = true; hal_sw(SW_LED_FAULT, true);
            if (u->src && u->st >= SRC_VBUS_ON && u->st != SRC_HR && u->st != SRC_HR_OFF) hard_reset(u, true);
        }
    } else { if (fault_latched && since(t_fault) > 3000) { fault_latched = false; hal_sw(SW_LED_FAULT, false); } if (!fault_latched) t_fault = 0; }
    hal_sw(SW_LED_PD, hub_mode && (u->st == UNATT || u->mv > 5000 || (hal_ms() >> 8 & 1)));
}

/* ------------------------------------------------------------------ entry points */
void pd_init(void)
{
    memset(P, 0, sizeof P); pw = PW_OFF; pw_hv = false; hub_mode = buck_on = usb_on = fault_latched = false;
    want_chg_mv = best_mv = 0; cable_ma = 3000; reserve_mw = reserve_sent_mw = RESERVE_MW; hub_mw = dr_tries = caps_sent = 0;
    t_over = t_hub = t_fault = t_dr = t_buck = 0; t_sup = hal_ms(); hub_rst = 0;
    for (int s = 0; s < NSW; s++) if (s != SW_SINK && s != SW_HUB_RUN) hal_sw(s, false);
    hal_sw(SW_SINK, true); hal_sw(SW_HUB_RUN, true);
    detach(&P[CHG]); detach(&P[UP]);
}
void pd_task(void)
{
    for (int i = 0; i < NPORT; i++) {
        struct port *p = &P[i];
        if (p->st == OFF) continue;
        if (p->st == UNATT || p->st == DEBOUNCE) { p->t_det = hal_ms(); run_unattached(p); continue; }
        struct msg m; bool have = false;
        /* a message that arrives while ours is unacknowledged waits, unless ours was cut short */
        if ((p->tx == TX_IDLE || p->tx == TX_FAILED) && p->q_in != p->q_out) { m = p->q[p->q_out & 3]; p->q_out++; have = true; }
        if (p->src) run_source(p, have ? &m : 0); else run_sink(p, have ? &m : 0);
    }
    pw_run();
    supervise();
}
void pd_info(struct pd_info *i)
{
    *i = (struct pd_info){ P[CHG].mv, P[CHG].ma, P[UP].mv, P[UP].ma, P[UP].src, P[UP].dfp, usb_on, cable_ma,
        reserve_mw, { P[CHG].st, P[UP].st } };
}

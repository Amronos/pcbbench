/* USB PD port engine. See pd.h. */
#include "pd.h"
#include <string.h>
#define MS(x) ((uint32_t)(x) * 1000u)
#define T_RECEIVE      1100u          /* GoodCRC timeout, us */
#define T_SENDER_RESP  MS(27)
#define T_CC_DEBOUNCE  MS(120)
#define T_PD_DEBOUNCE  MS(15)
#define T_SINK_TX      MS(18)
#define N_CAPS         50
enum { TX_IDLE, TX_BUSY, TX_DONE };
static bool el(uint32_t t, uint32_t d) { return (uint32_t)(pd_hw_now() - t) >= d; }
static uint16_t rd16(const uint8_t *d) { return (uint16_t)(d[0] | d[1] << 8); }
static uint32_t rd32(const uint8_t *d) { return d[0] | d[1] << 8 | d[2] << 16 | (uint32_t)d[3] << 24; }

/* ------------------------------------------------ protocol layer */
static uint16_t header(pd_port_t *p, uint8_t sop, uint8_t type, uint8_t n, uint8_t id) {
    uint16_t h = (uint16_t)(type | p->rev << 6 | id << 9 | n << 12);
    if (sop == SOP) h |= (uint16_t)((p->dfp ? 1 : 0) << 5 | (p->src ? 1 : 0) << 8);
    return h;                                     /* on SOP' bit 8 = cable plug: 0 for a port */
}
static void proto_reset(pd_port_t *p) {
    p->txid[0] = p->txid[1] = 0; p->rxid[0] = p->rxid[1] = -1; p->tx_state = TX_IDLE; p->rxq_r = p->rxq_w;
}
static bool send(pd_port_t *p, uint8_t sop, uint8_t type, const uint32_t *o, uint8_t n) {
    if (p->tx_state == TX_BUSY) return false;
    uint16_t h = header(p, sop, type, n, p->txid[sop]);
    p->tx_buf[0] = (uint8_t)h; p->tx_buf[1] = (uint8_t)(h >> 8);
    for (int i = 0; i < n; i++) for (int k = 0; k < 4; k++) p->tx_buf[2 + 4 * i + k] = (uint8_t)(o[i] >> (8 * k));
    p->tx_len = (uint8_t)(2 + 4 * n); p->tx_sop = sop; p->tx_try = 0; p->tx_ok = false; p->tx_state = TX_BUSY;
    p->tx_t = pd_hw_now(); pd_hw_tx(p, sop, p->tx_buf, p->tx_len); return true;
}
static bool ctrl(pd_port_t *p, uint8_t type) { return send(p, SOP, type, 0, 0); }
static void tx_poll(pd_port_t *p) {
    if (p->tx_state != TX_BUSY) return;
    /* frame time (about 34 us per byte incl. overhead) + tReceive */
    if (!el(p->tx_t, 500u + 34u * p->tx_len + T_RECEIVE)) return;
    uint8_t max = p->tx_sop != SOP ? 0 : (p->rev == 2 ? 2 : 3);
    if (p->tx_try++ < max) { p->tx_t = pd_hw_now(); pd_hw_tx(p, p->tx_sop, p->tx_buf, p->tx_len); }
    else { p->txid[p->tx_sop] = (p->txid[p->tx_sop] + 1) & 7; p->tx_ok = false; p->tx_state = TX_DONE; }
}
void pd_rx_frame(pd_port_t *p, uint8_t sop, const uint8_t *d, uint8_t len) {
    if (len < 2 || sop > SOP_P || p->tc != TC_ATTACHED) return;
    uint16_t h = rd16(d); uint8_t type = h & 0x1F, n = (h >> 12) & 7, id = (h >> 9) & 7;
    if (sop == SOP_P && !(h & 0x100)) return;                 /* not from a cable plug */
    if (n == 0 && type == M_GOODCRC) {
        if (p->tx_state == TX_BUSY && sop == p->tx_sop && id == p->txid[sop]) {
            p->txid[sop] = (p->txid[sop] + 1) & 7; p->tx_ok = true; p->tx_state = TX_DONE;
        }
        return;
    }
    uint8_t rev = (h >> 6) & 3; if (rev > 2) rev = 2;
    if (rev < p->rev && sop == SOP) p->rev = rev ? rev : 1;
    uint16_t g = header(p, sop, M_GOODCRC, 0, id);
    p->gcrc[0] = (uint8_t)g; p->gcrc[1] = (uint8_t)(g >> 8);
    pd_hw_tx(p, sop, p->gcrc, 2);
    if (n == 0 && type == M_SOFT_RESET && !(h & 0x8000)) { p->rxid[sop] = -1; p->txid[sop] = 0; if (p->tx_state == TX_BUSY) p->tx_state = TX_IDLE; }
    if (p->rxid[sop] == (int8_t)id) return;                   /* retransmission */
    p->rxid[sop] = (int8_t)id;
    uint8_t w = p->rxq_w, nx = (w + 1) & 3; if (nx == p->rxq_r) return;
    p->rxq[w].sop = sop; p->rxq[w].len = len > 30 ? 30 : len; memcpy(p->rxq[w].d, d, p->rxq[w].len); p->rxq_w = nx;
}
void pd_rx_hard_reset(pd_port_t *p) { if (p->tc == TC_ATTACHED) p->hard_rx = true; }

/* ------------------------------------------------ helpers */
static void pe(pd_port_t *p, pe_state_t s) { p->pe = s; p->pe_t = pd_hw_now(); p->pe_new = true; p->step = 0; }
static void ams_end(pd_port_t *p) { if (p->ams_hold) { p->ams_hold = false; if (p->src) pd_hw_pull(p, PULL_RP_3A0); } }
/* PD3 collision avoidance: a source announces SinkTxNG before starting; a sink waits for SinkTxOK */
static bool ams_ready(pd_port_t *p) {
    if (p->rev < 2 || !p->explicit_contract) return true;
    if (p->src) {
        if (!p->ams_hold) { p->ams_hold = true; p->ams_t = pd_hw_now(); pd_hw_pull(p, PULL_RP_1A5); return false; }
        return el(p->ams_t, T_SINK_TX);
    }
    uint8_t c[2]; pd_hw_cc(p, &c[0], &c[1]); return c[p->cc - 1] == CC_RP_3A0;
}
static void hard_reset(pd_port_t *p) { p->hr_cnt++; pd_hw_tx_hard_reset(p); pe(p, PE_HARD_RESET); p->step = 1; }
static void ready(pd_port_t *p) { ams_end(p); pe(p, p->src ? PE_SRC_READY : PE_SNK_READY); }
static void soft_reset(pd_port_t *p) { proto_reset(p); pe(p, PE_SOFT_RESET); }

static void attach(pd_port_t *p, bool src) {
    p->tc = TC_ATTACHED; p->src = src; p->dfp = src; p->rev = 2; proto_reset(p); p->hard_rx = false;
    p->explicit_contract = false; p->caps_cnt = p->hr_cnt = 0; p->cable_done = p->cable_5a = false; p->cable_try = 0;
    p->pd_partner = p->pd_capable_fail = false; p->dr_done = false; p->dr_fail = p->pr_fail = 0;
    p->req_dr = p->req_pr = p->req_caps = false; p->mv = 5000; p->ma = 0; p->partner_n = 0; p->ams_hold = false; p->sel = 1;
    pd_hw_polarity(p, p->cc, true);
    if (src) { if (p->vconn_need) pd_hw_vconn(p, true); pd_hw_source(p, 5000, (uint16_t)pdo_ma(p->src_pdo[0])); pe(p, PE_SRC_STARTUP); }
    else pe(p, PE_SNK_WAIT_CAPS);
    pd_hw_role(p);
}
static void drop(pd_port_t *p) {
    bool was = p->tc == TC_ATTACHED;
    pd_hw_polarity(p, 0, false); pd_hw_vconn(p, false);
    if (was) { if (p->src) pd_hw_source(p, 0, 0); else pd_hw_sink(p, 0, 0); }
    p->pe = PE_OFF; p->explicit_contract = false; p->mv = p->ma = 0; p->src = p->dfp = false; proto_reset(p); p->ams_hold = false;
    p->tc = TC_UNATTACHED; p->tc_t = p->det_t = pd_hw_now();
    if (was) pd_hw_role(p);
}
void pd_detach(pd_port_t *p) { drop(p); p->tc = TC_RECOVERY; p->tc_t = pd_hw_now(); pd_hw_pull(p, PULL_OPEN); }
void pd_init(pd_port_t *p, uint8_t id) {
    p->id = id; p->tc = TC_UNATTACHED; p->pe = PE_OFF; p->rxid[0] = p->rxid[1] = -1; p->rev = 2;
    p->pull_rp = false; p->tc_t = p->det_t = pd_hw_now(); pd_hw_pull(p, p->can_sink ? PULL_RD : PULL_OPEN); pd_hw_polarity(p, 0, false);
}

/* ------------------------------------------------ Type-C connection */
static void tc_poll(pd_port_t *p) {
    uint8_t a, b; uint32_t v = pd_hw_vbus_mv(p); pd_hw_cc(p, &a, &b);
    switch (p->tc) {
    case TC_RECOVERY:
        if (el(p->tc_t, MS(200)) && v < 1500) { p->tc = TC_UNATTACHED; p->tc_t = pd_hw_now(); p->pull_rp = p->prefer_source && p->can_source; pd_hw_pull(p, p->pull_rp ? PULL_RP_3A0 : PULL_RD); }
        break;
    case TC_UNATTACHED: {
        bool hit = p->pull_rp ? (a == CC_RD || b == CC_RD) : (v > 4000 && (a >= CC_RP_DEF || b >= CC_RP_DEF));
        if (p->pull_rp && v > 1500) hit = false;                /* vSafe0V before sourcing */
        if (hit) { p->tc = TC_ATTACH_WAIT; p->det_t = pd_hw_now(); break; }
        bool want = p->can_source && (!p->can_sink || el(p->tc_t, p->pull_rp ? MS(60) : MS(35)));
        if (want && !p->can_sink && p->pull_rp) want = false;
        if (want || (p->pull_rp && !p->can_source)) {
            p->pull_rp = p->can_source && (!p->pull_rp || !p->can_sink); p->tc_t = pd_hw_now(); pd_hw_pull(p, p->pull_rp ? PULL_RP_3A0 : PULL_RD);
        }
        break; }
    case TC_ATTACH_WAIT: {
        bool rd = a == CC_RD || b == CC_RD, rp = a >= CC_RP_DEF || b >= CC_RP_DEF;
        if ((p->pull_rp && (!p->can_source || !rd || v > 1500)) || (!p->pull_rp && (!rp || v < 4000))) { p->tc = TC_UNATTACHED; p->tc_t = pd_hw_now(); break; }
        if (!el(p->det_t, T_CC_DEBOUNCE)) break;
        if (p->pull_rp) { if (a == CC_RD && b == CC_RD) break; p->cc = a == CC_RD ? 1 : 2; p->vconn_need = (p->cc == 1 ? b : a) == CC_RA; }
        else { p->cc = a >= b ? 1 : 2; p->partner_rp = a >= b ? a : b; }
        attach(p, p->pull_rp);
        break; }
    case TC_ATTACHED: {
        uint8_t c = p->cc == 1 ? a : b;
        bool swapping = p->pe == PE_PR_WAIT_OFF || p->pe == PE_PR_VBUS_ON || p->pe == PE_PR_SRC_OFF || p->pe == PE_PR_SRC_WAIT || p->pe == PE_HARD_RESET || p->pe == PE_HARD_RESET_SRC_OFF;
        bool gone = p->src ? c == CC_OPEN : v < 3500;
        if (!p->src && c >= CC_RP_DEF) p->partner_rp = c;
        if (swapping && !(p->pe == PE_HARD_RESET_SRC_OFF && gone)) gone = false;
        if (!gone) p->det_t = pd_hw_now();
        else if (el(p->det_t, T_PD_DEBOUNCE)) drop(p), pd_hw_pull(p, p->pull_rp ? PULL_RP_3A0 : PULL_RD);
        break; }
    }
}

/* ------------------------------------------------ policy engine */
static void choose_and_request(pd_port_t *p) {
    uint32_t best = 0; uint8_t s = 1;
    for (int i = 0; i < p->partner_n; i++) {
        uint32_t o = p->partner_pdo[i]; if (o >> 30) continue;           /* fixed supplies only */
        uint32_t mv = pdo_mv(o), ma = pdo_ma(o); if (ma > 5000) ma = 5000;
        if (mv < 5000 || mv > 20000) continue;
        uint32_t w = mv / 50 * (ma / 10);
        if (w >= best) { best = w; s = (uint8_t)(i + 1); }                /* tie: the higher voltage */
    }
    p->sel = s; uint32_t ma = pdo_ma(p->partner_pdo[s - 1]); if (ma > 5000) ma = 5000;
    uint32_t rdo = (uint32_t)s << 28 | 1u << 25 | 1u << 24 | (ma / 10) << 10 | ma / 10;  /* comms capable, no suspend */
    p->mv = (uint16_t)pdo_mv(p->partner_pdo[s - 1]); p->ma = (uint16_t)ma; p->rdo = rdo;
    send(p, SOP, D_REQUEST, &rdo, 1); pe(p, PE_SNK_WAIT_ACCEPT);
}
static bool request_ok(pd_port_t *p, uint32_t rdo) {
    uint8_t s = rdo >> 28 & 7; if (!s || s > p->src_n) return false;
    return (rdo >> 10 & 0x3FF) * 10 <= pdo_ma(p->src_pdo[s - 1]);
}
static void unsupported(pd_port_t *p) { ctrl(p, p->rev == 2 ? M_NOT_SUPPORTED : M_REJECT); }
static void do_accept_swap_dr(pd_port_t *p) { p->dfp = !p->dfp; p->dr_done = true; p->req_dr = false; pd_hw_role(p); }

static void rx_msg(pd_port_t *p, const uint8_t *d, uint8_t sop) {
    uint16_t h = rd16(d); uint8_t t = h & 0x1F, n = (h >> 12) & 7; uint32_t o[PD_MAX_OBJ];
    if (sop == SOP_P) {
        if (n && t == D_VDM && p->pe == PE_SRC_CABLE) {
            uint32_t v = rd32(d + 2);
            if ((v & 0x80DF) == 0x8041 && n >= 5) { uint32_t c = rd32(d + 2 + 16); p->cable_5a = (c >> 5 & 3) == 2; }
            p->cable_done = true; pe(p, PE_SRC_SEND_CAPS);
        }
        return;
    }
    p->pd_partner = true;
    if (h & 0x8000) { unsupported(p); return; }
    for (int i = 0; i < n; i++) o[i] = rd32(d + 2 + 4 * i);
    bool rdy = p->pe == PE_SRC_READY || p->pe == PE_SNK_READY;
    if (n) switch (t) {
    case D_SRC_CAP:
        if (p->src) { if (rdy) unsupported(p); return; }
        memcpy(p->partner_pdo, o, 4u * n); p->partner_n = n; p->hr_cnt = 0; ams_end(p); choose_and_request(p); return;
    case D_REQUEST:
        if (!p->src || (p->pe != PE_SRC_WAIT_REQ && p->pe != PE_SRC_READY)) { if (rdy) unsupported(p); return; }
        if (!request_ok(p, o[0])) { ctrl(p, M_REJECT); if (p->explicit_contract) ready(p); return; }
        p->rdo = o[0]; p->sel = o[0] >> 28 & 7; p->cap_mismatch = o[0] >> 26 & 1; ctrl(p, M_ACCEPT); pe(p, PE_SRC_TRANSITION); return;
    case D_VDM:
        if (!(o[0] & 0x8000)) { if (p->rev == 2) unsupported(p); return; }  /* unstructured */
        if ((o[0] >> 6 & 3) == 0 && !p->dfp) {                              /* REQ to a UFP: NAK */
            uint32_t v = (o[0] & ~0xC0u) | 0x80; if ((o[0] & 31) != 6) send(p, SOP, D_VDM, &v, 1);
        } else if (p->rev == 2 && (o[0] >> 6 & 3) == 0) unsupported(p);
        return;
    case D_BIST: return;
    case D_SNK_CAP: return;
    default: unsupported(p); return;
    }
    switch (t) {
    case M_ACCEPT:
        if (p->pe == PE_SNK_WAIT_ACCEPT) pe(p, PE_SNK_WAIT_PSRDY);
        else if (p->pe == PE_WAIT_DR) { do_accept_swap_dr(p); ready(p); }
        else if (p->pe == PE_WAIT_PR) { ams_end(p); pd_hw_sink(p, 0, 0); pe(p, PE_PR_WAIT_OFF); }
        else if (p->pe == PE_SOFT_RESET) { if (p->src) pe(p, PE_SRC_SEND_CAPS); else pe(p, PE_SNK_WAIT_CAPS); }
        else if (rdy) soft_reset(p);
        break;
    case M_REJECT: case M_WAIT: case M_NOT_SUPPORTED:
        if (p->pe == PE_SNK_WAIT_ACCEPT) { if (p->explicit_contract) ready(p); else pe(p, PE_SNK_WAIT_CAPS); }
        else if (p->pe == PE_WAIT_DR) { p->dr_fail += t == M_WAIT ? 1 : 3; ready(p); }
        else if (p->pe == PE_WAIT_PR) { p->pr_fail += t == M_WAIT ? 1 : 3; ready(p); }
        break;
    case M_PS_RDY:
        if (p->pe == PE_SNK_WAIT_PSRDY) { p->explicit_contract = true; pd_hw_sink(p, p->mv, p->ma); ready(p); }
        else if (p->pe == PE_PR_WAIT_OFF) pe(p, PE_PR_VBUS_ON);
        else if (p->pe == PE_PR_SRC_WAIT) { proto_reset(p); p->explicit_contract = false; pe(p, PE_SNK_WAIT_CAPS); }
        break;
    case M_GET_SRC_CAP: if (p->can_source && rdy) { if (p->src) pe(p, PE_SRC_SEND_CAPS); else send(p, SOP, D_SRC_CAP, p->src_pdo, p->src_n); } else unsupported(p); break;
    case M_GET_SNK_CAP: { uint32_t s = pdo_fixed(5000, p->can_source ? 900 : 3000, (p->can_source ? 1u << 29 : 0) | 1u << 26 | 1u << 25);
        if (p->can_sink) send(p, SOP, D_SNK_CAP, &s, 1); else unsupported(p); break; }
    case M_DR_SWAP:
        if (p->accept_dr && rdy) { ctrl(p, M_ACCEPT); p->step = 10; } else unsupported(p); break;
    case M_PR_SWAP:
        if (p->accept_pr && rdy) { ctrl(p, M_ACCEPT); if (p->src) pe(p, PE_PR_SRC_OFF); else { pd_hw_sink(p, 0, 0); pe(p, PE_PR_WAIT_OFF); } } else unsupported(p); break;
    case M_SOFT_RESET: ams_end(p); ctrl(p, M_ACCEPT); if (p->src) pe(p, PE_SRC_SEND_CAPS); else pe(p, PE_SNK_WAIT_CAPS); break;
    case M_PING: case M_GOTOMIN: break;
    case M_VCONN_SWAP: ctrl(p, p->rev == 2 ? M_NOT_SUPPORTED : M_REJECT); break;
    default: unsupported(p);
    }
}
static void after_hard_reset(pd_port_t *p) {
    proto_reset(p); p->explicit_contract = false; p->mv = 5000; p->ma = 0; p->rev = 2; p->ams_hold = false; p->caps_cnt = 0;
}
static void pe_poll(pd_port_t *p) {
    bool nw = p->pe_new; p->pe_new = false; bool txd = p->tx_state == TX_DONE, ok = p->tx_ok; if (txd) p->tx_state = TX_IDLE;
    bool idle = p->tx_state == TX_IDLE;
    switch (p->pe) {
    case PE_SRC_STARTUP:
        if (pd_hw_source_ready(p) && el(p->pe_t, MS(100))) pe(p, p->vconn_need && !p->cable_done ? PE_SRC_CABLE : PE_SRC_SEND_CAPS);
        else if (el(p->pe_t, MS(500))) pd_detach(p);
        break;
    case PE_SRC_CABLE:                                       /* Discover Identity to the cable plug */
        if (idle && p->step == 0) { uint32_t v = 0xFF008001u; send(p, SOP_P, D_VDM, &v, 1); p->step = 1; p->pe_t = pd_hw_now(); }
        else if ((txd && !ok) || el(p->pe_t, MS(35))) { if (++p->cable_try >= 8) { p->cable_done = true; pe(p, PE_SRC_SEND_CAPS); } else p->step = 2; }
        if (p->step == 2 && el(p->pe_t, MS(45))) p->step = 0;
        break;
    case PE_SRC_SEND_CAPS:
        if (txd && p->step == 1) {
            if (ok) { p->hr_cnt = 0; p->caps_cnt = 0; pe(p, PE_SRC_WAIT_REQ); }
            else if (p->explicit_contract) soft_reset(p);
            else { p->step = 0; p->pe_t = pd_hw_now(); if (++p->caps_cnt > N_CAPS) { p->pd_capable_fail = true; p->pe_t = pd_hw_now(); p->caps_cnt = 0; } }
        } else if (idle && p->step == 0 && (nw || el(p->pe_t, MS(130)) || p->explicit_contract) && ams_ready(p)) {
            uint32_t o[PD_MAX_OBJ]; for (int i = 0; i < p->src_n; i++) { o[i] = p->src_pdo[i]; if (!p->cable_5a && pdo_ma(o[i]) > 3000) { o[i] = (o[i] & ~0x3FFu) | 300; } }
            if (send(p, SOP, D_SRC_CAP, o, p->src_n)) p->step = 1;
        }
        break;
    case PE_SRC_WAIT_REQ: if (el(p->pe_t, T_SENDER_RESP)) hard_reset(p); break;
    case PE_SRC_TRANSITION:                                  /* Accept sent: tSrcTransition, then move the supply */
        if (txd && !ok) { soft_reset(p); break; }
        if (el(p->pe_t, MS(30))) { uint32_t o = p->src_pdo[p->sel - 1]; p->mv = (uint16_t)pdo_mv(o); p->ma = (uint16_t)((p->rdo >> 10 & 0x3FF) * 10); pd_hw_source(p, p->mv, p->ma); pe(p, PE_SRC_POWER); }
        break;
    case PE_SRC_POWER:
        if (p->step == 0 && pd_hw_source_ready(p) && el(p->pe_t, MS(5))) { if (ctrl(p, M_PS_RDY)) p->step = 1; }
        else if (p->step == 1 && txd) { if (ok) { p->explicit_contract = true; p->cable_done = true; ready(p); pd_hw_role(p); } else hard_reset(p); }
        else if (p->step == 0 && el(p->pe_t, MS(275))) hard_reset(p);
        break;
    case PE_SNK_WAIT_CAPS:
        if (el(p->pe_t, p->hr_cnt ? MS(600) : MS(500))) {
            if (p->hr_cnt < 2 && !p->explicit_contract) hard_reset(p);
            else { p->pd_capable_fail = true; p->pe_t = pd_hw_now(); p->ma = p->partner_rp == CC_RP_3A0 ? 3000 : p->partner_rp == CC_RP_1A5 ? 1500 : 500; pd_hw_sink(p, 5000, p->ma); pe(p, PE_SNK_READY); }
        }
        break;
    case PE_SNK_WAIT_ACCEPT: if ((txd && !ok) || el(p->pe_t, T_SENDER_RESP + MS(2))) { if (txd && !ok) soft_reset(p); else hard_reset(p); } break;
    case PE_SNK_WAIT_PSRDY: if (el(p->pe_t, MS(500))) hard_reset(p); break;
    case PE_SRC_READY: case PE_SNK_READY:
        if (p->step == 10) { if (txd) { p->step = 0; if (ok) do_accept_swap_dr(p); } break; }
        if (txd && !ok) { soft_reset(p); break; }
        if (!idle || !el(p->pe_t, MS(40))) break;
        if (p->src && p->req_caps) { p->req_caps = false; pe(p, PE_SRC_SEND_CAPS); break; }
        if (!p->explicit_contract) break;
        if (p->req_dr && p->dr_fail < 3 && el(p->dr_t, MS(150))) {
            if (ams_ready(p)) { if (ctrl(p, M_DR_SWAP)) { p->req_dr = false; p->dr_t = pd_hw_now(); pe(p, PE_WAIT_DR); } }
        } else if (p->req_pr && !p->src && p->can_source && p->pr_fail < 3 && el(p->dr_t, MS(150))) {
            if (ams_ready(p)) { if (ctrl(p, M_PR_SWAP)) { p->req_pr = false; p->dr_t = pd_hw_now(); pe(p, PE_WAIT_PR); } }
        }
        break;
    case PE_WAIT_DR: if ((txd && !ok) || el(p->pe_t, T_SENDER_RESP + MS(3))) { p->dr_fail++; if (txd && !ok) soft_reset(p); else ready(p); } break;
    case PE_WAIT_PR: if ((txd && !ok) || el(p->pe_t, T_SENDER_RESP + MS(3))) { p->pr_fail++; if (txd && !ok) soft_reset(p); else ready(p); } break;
    /* power role swap, sink -> source */
    case PE_PR_WAIT_OFF: if (el(p->pe_t, MS(900))) pd_detach(p); break;
    case PE_PR_VBUS_ON:
        if (nw) { p->src = true; p->pull_rp = true; pd_hw_pull(p, PULL_RP_3A0); pd_hw_source(p, 5000, (uint16_t)pdo_ma(p->src_pdo[0])); }
        else if (p->step == 0 && pd_hw_source_ready(p) && idle) { if (ctrl(p, M_PS_RDY)) p->step = 1; }
        else if (p->step == 1 && txd) { if (!ok) { pd_detach(p); break; } p->step = 2; p->pe_t = pd_hw_now(); p->req_pr = false; }
        else if (p->step == 2 && el(p->pe_t, MS(25))) { proto_reset(p); p->explicit_contract = false; p->mv = 5000; p->caps_cnt = 0; pd_hw_role(p); pe(p, PE_SRC_SEND_CAPS); }
        else if (p->step == 0 && el(p->pe_t, MS(450))) pd_detach(p);
        break;
    /* power role swap, source -> sink */
    case PE_PR_SRC_OFF:
        if (p->step == 0 && el(p->pe_t, MS(30))) { pd_hw_source(p, 0, 0); p->step = 1; }
        else if (p->step == 1 && pd_hw_vbus_mv(p) < 800) { p->src = false; p->pull_rp = false; pd_hw_pull(p, PULL_RD); if (ctrl(p, M_PS_RDY)) p->step = 2; }
        else if (p->step == 2 && txd) { if (ok) pe(p, PE_PR_SRC_WAIT); else pd_detach(p); }
        break;
    case PE_PR_SRC_WAIT: if (el(p->pe_t, MS(480))) pd_detach(p); break;
    case PE_SOFT_RESET:
        if (p->step == 0) { if (ctrl(p, M_SOFT_RESET)) p->step = 1; }
        else if ((txd && !ok) || el(p->pe_t, T_SENDER_RESP + MS(5))) hard_reset(p);
        break;
    case PE_HARD_RESET:                                      /* step 1: we sent it, 0: we received it */
        after_hard_reset(p);
        if (p->hr_cnt > 5) { pd_detach(p); break; }
        if (p->src) { if (el(p->pe_t, MS(30))) { pd_hw_source(p, 0, 0); pd_hw_vconn(p, false); pe(p, PE_HARD_RESET_SRC_OFF); } }
        else { pd_hw_sink(p, 5000, 0); if (p->dfp) { p->dfp = false; pd_hw_role(p); } pe(p, PE_HARD_RESET_SRC_OFF); }
        break;
    case PE_HARD_RESET_SRC_OFF:
        if (p->src) {
            if (el(p->pe_t, MS(800)) && pd_hw_vbus_mv(p) < 800) { p->dfp = true; p->dr_done = false; p->dr_fail = 0; if (p->vconn_need) pd_hw_vconn(p, true); pd_hw_source(p, 5000, (uint16_t)pdo_ma(p->src_pdo[0])); pd_hw_role(p); pe(p, PE_SRC_STARTUP); }
        } else if (el(p->pe_t, MS(5))) {
            if (p->step == 0 && pd_hw_vbus_mv(p) < 3500) p->step = 1;
            if ((p->step == 1 && pd_hw_vbus_mv(p) > 4000) || (p->step == 0 && el(p->pe_t, MS(700)))) pe(p, PE_SNK_WAIT_CAPS);
            else if (el(p->pe_t, MS(2500))) pd_detach(p);
        }
        break;
    default: break;
    }
}
void pd_poll(pd_port_t *p) {
    tc_poll(p);
    if (p->tc != TC_ATTACHED) return;
    if (p->hard_rx) { p->hard_rx = false; ams_end(p); p->hr_cnt = 0; pe(p, PE_HARD_RESET); }
    tx_poll(p);
    while (p->tc == TC_ATTACHED && p->rxq_r != p->rxq_w && p->tx_state != TX_BUSY) {
        uint8_t r = p->rxq_r; if (p->tx_state == TX_DONE) { pe_poll(p); if (p->rxq_r == p->rxq_w || p->tx_state == TX_BUSY) break; r = p->rxq_r; }
        uint8_t d[30]; uint8_t s = p->rxq[r].sop; memcpy(d, p->rxq[r].d, 30); p->rxq_r = (r + 1) & 3; rx_msg(p, d, s);
    }
    pe_poll(p);
}

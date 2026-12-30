/* Laptop port.
 *  - Without a useful charger the hub is a plain bus powered device: Rd on CC, no PD.
 *  - With one the hub is a PD 2.0 source. It passes the charger's voltages on, takes its
 *    own share off the current, and swaps the data role so that the laptop is the host. */
#include "hub.h"

#define SOURCE_MIN_MW 27000u /* below this the charger only feeds the hub */
#define N_CAPS        20     /* unanswered Source_Capabilities before giving up on PD */

static void go(upport_t *u, up_state_t st, uint32_t until) { u->st = st; u->t = until; }

static bool source_ok(const sink_t *s) { return s->idx && sink_max_mw(s) >= SOURCE_MIN_MW; }

uint8_t offer_build(const uint32_t *chg, uint8_t n, uint32_t reserve_mw, uint32_t cable_ma,
                    uint32_t *out)
{
    uint8_t k = 0;
    for (int i = 0; i < n; i++) {
        uint32_t mv = PDO_MV(chg[i]), ma = PDO_MA(chg[i]);
        if (!PDO_IS_FIXED(chg[i]) || mv < 5000 || mv > 20000) continue;
        uint32_t share = (reserve_mw * 1000u + mv - 1) / mv;
        ma = ma > share ? ma - share : 0;
        if (ma > cable_ma) ma = cable_ma;
        ma -= ma % 50;
        if (k == 0 && ma < 500) ma = 500;    /* 5 V must be offered */
        if (ma < 500) continue;
        out[k++] = PDO_FIXED(mv, ma);
    }
    /* unconstrained power, USB communications capable, dual-role data */
    if (k) out[0] |= (1u << 27) | (1u << 26) | (1u << 25);
    return k;
}

static void open_port(upport_t *u, sink_t *s, uint32_t now)
{
    phy_enable(PORT_UP, -1);
    up_switch(false, true, -1);
    cc_set(PORT_UP, CC_OPEN);
    prl_init(&u->prl, PORT_UP, true, true);
    u->contract = u->resend = u->sent = false;
    u->reply = u->tries = 0;
    u->mv = u->ma = 0;
    u->vconn = -1;
    u->t_floor = now + MS(20);
    sink_want(s, 5000);
    go(u, UP_OPEN, now + MS(250)); /* tErrorRecovery */
}

void up_init(upport_t *u, uint32_t now)
{
    *u = (upport_t){0};
    u->cc = u->vconn = -1;
    u->cable_ma = 3000;
    prl_init(&u->prl, PORT_UP, true, true);
    /* A laptop may already be feeding us through the dead battery Rd: keep Rd. */
    up_switch(false, false, -1);
    cc_set(PORT_UP, CC_RD);
    go(u, UP_RD_WAIT, now + MS(3000));
}

static void vbus_off(upport_t *u, sink_t *s, uint32_t now)
{
    up_switch(false, true, -1);
    prl_init(&u->prl, PORT_UP, true, true);
    u->contract = u->resend = u->sent = false;
    u->reply = 0;
    u->mv = u->ma = 0;
    sink_want(s, 5000);
    u->t_floor = now + MS(750);      /* tSrcRecover */
    go(u, UP_RESET, now + MS(2500));
}

static void hard_reset(upport_t *u, sink_t *s, uint32_t now)
{
    phy_hard_reset(PORT_UP);
    if (++u->resets > 3) { u->no_pd = true; u->resets = 0; open_port(u, s, now); return; }
    vbus_off(u, s, now);
}

void up_hard_reset_rx(upport_t *u, uint32_t now)
{
    if (u->st < UP_CABLE || u->st == UP_RESET) return;
    prl_reset(&u->prl);
    /* tPSHardReset: keep VBUS for 25..35 ms, then cycle it (handled in up_run) */
    u->reply = 0;
    u->sent = true;
    u->t_floor = 0;
    go(u, UP_RESET, now + MS(30));
}

static void send_caps(upport_t *u, sink_t *s, uint32_t now)
{
    u->n = offer_build(s->pdo, s->n, hub_reserve_mw, u->cable_ma, u->pdo);
    u->seen_caps = s->caps_seq;
    u->resend = false;
    if (u->n && prl_data(&u->prl, SOP, D_SRC_CAP, u->pdo, u->n, now)) u->sent = true;
}

static void on_request(upport_t *u, uint32_t rdo)
{
    uint8_t pos = (rdo >> 28) & 7;
    uint32_t op = ((rdo >> 10) & 0x3FF) * 10;
    if (u->st != UP_WAIT_REQ && u->st != UP_CAPS && u->st != UP_READY) { u->reply = C_WAIT; return; }
    if (pos == 0 || pos > u->n || op > PDO_MA(u->pdo[pos - 1])) { u->reply = C_REJECT; return; }
    u->req_mv = PDO_MV(u->pdo[pos - 1]);
    u->req_ma = op;
    u->st = UP_ACCEPT;
    u->sent = false;
}

void up_rx(upport_t *u, sink_t *s, const pd_msg_t *m, uint32_t now)
{
    (void)s;
    if (!prl_rx(&u->prl, m) || u->st < UP_CABLE || u->st == UP_RESET) return;
    uint8_t n = HDR_NDO(m->hdr), t = HDR_TYPE(m->hdr);
    if (m->sop == SOP_P) {
        /* Discover Identity ACK from the cable: current rating in the cable VDO */
        if (n >= 5 && t == D_VDM && (m->obj[0] >> 16) == 0xFF00 && (m->obj[0] & 0xDF) == 0x41) {
            u->cable_ma = ((m->obj[4] >> 5) & 3) == 2 ? 5000 : 3000;
            if (u->st == UP_CABLE) { u->tries = 0; go(u, UP_CAPS, now); }
        }
        return;
    }
    if (m->sop != SOP) return;
    if (HDR_EXT(m->hdr)) { u->reply = C_REJECT; return; }
    if (n) {
        if (t == D_REQUEST) on_request(u, m->obj[0]);
        else if (t == D_VDM && (m->obj[0] & 0x8000) && ((m->obj[0] >> 6) & 3) == 0
                 && (m->obj[0] & 0x1F) != 6) {
            uint32_t nak = (m->obj[0] & 0xFFFF1F1Fu) | (2u << 6);
            if (prl_ready(&u->prl)) prl_data(&u->prl, SOP, D_VDM, &nak, 1, now);
        }
        return;
    }
    switch (t) {
    case C_ACCEPT:
        if (u->st == UP_DRS) { u->prl.dfp = false; u->drs_tries = 0; go(u, UP_READY, now); }
        break;
    case C_REJECT: case C_WAIT:
        if (u->st == UP_DRS) { u->t_drs = now + MS(500); go(u, UP_READY, now); }
        break;
    case C_DR_SWAP:
        /* Accept only in the direction that makes the laptop the host. */
        u->reply = u->prl.dfp && u->st == UP_READY ? C_DR_SWAP : C_REJECT;
        break;
    case C_GET_SRC_CAP: u->resend = true; break;
    case C_SOFT_RESET:
        u->reply = C_ACCEPT;
        u->tries = 0;
        go(u, UP_CAPS, now + MS(20));
        break;
    case C_GET_SNK_CAP: case C_PR_SWAP: case C_VCONN_SWAP: u->reply = C_REJECT; break;
    default: break;
    }
}

static int find(cc_mode_t mode, int *ra)
{
    uint8_t v[2];
    cc_read(PORT_UP, v);
    *ra = -1;
    if (mode == CC_RD) {                       /* looking for Rp on one line */
        if (v[0] >= 1 && v[1] == 0) return 0;
        if (v[1] >= 1 && v[0] == 0) return 1;
        return -1;
    }
    if ((v[0] == 1) == (v[1] == 1)) return -1; /* none, or a debug accessory */
    int cc = v[0] == 1 ? 0 : 1;
    if (v[!cc] == 0) *ra = !cc;                /* Ra: the cable wants VCONN */
    return cc;
}

static bool near(uint32_t mv, uint32_t target) { return mv > target * 92 / 100 && mv < target * 108 / 100; }

void up_run(upport_t *u, sink_t *s, uint32_t now)
{
    int ra;
    prl_run(&u->prl, now);
    tx_state_t r = u->prl.tx == TX_DONE || u->prl.tx == TX_FAIL ? prl_result(&u->prl) : TX_IDLE;

    if (u->st >= UP_PREP) {
        uint8_t v[2];
        /* charger gone: stop sourcing at once */
        if (!source_ok(s) || chg_mv() < 3700) { u->no_pd = false; open_port(u, s, now); return; }
        /* laptop unplugged: its Rd is gone */
        cc_read(PORT_UP, v);
        if (v[(int)u->cc] != 2) u->t_db = now + MS(15);
        else if (expired(now, u->t_db)) {
            u->no_pd = false; u->resets = 0; u->cable_ma = 3000;
            open_port(u, s, now);
            return;
        }
    }

    if (u->st >= UP_CAPS && u->st <= UP_DRS && u->st != UP_ACCEPT && u->reply && prl_ready(&u->prl)) {
        uint8_t c = u->reply;
        u->reply = 0;
        prl_ctrl(&u->prl, c == C_DR_SWAP ? C_ACCEPT : c, now);
        if (c == C_DR_SWAP) { u->prl.dfp = false; u->t_drs = now; }
        return;
    }

    if (u->st >= UP_READY && u->contract && u->st != UP_RESET) {
        uint32_t i = up_ma(), h = iup_ma(), lap = i > h ? i - h : 0;
        if (lap <= u->ma * 115 / 100 + 200) u->t_oc = now + MS(100);
        else if (expired(now, u->t_oc)) { u->fault = true; hard_reset(u, s, now); return; }
        /* The switch opens on its own for over-current, over-voltage and heat. */
        if (u->st != UP_READY || up_mv() > u->mv * 80 / 100) u->t_uv = now + MS(20);
        else if (expired(now, u->t_uv)) { u->fault = true; hard_reset(u, s, now); return; }
    }

    switch (u->st) {
    case UP_OPEN:
        if (!expired(now, u->t)) break;
        u->t_db = now + MS(120);
        u->cc = -1;
        if (source_ok(s) && !u->no_pd) {
            up_switch(false, true, -1);
            cc_set(PORT_UP, CC_RP);
            go(u, UP_RP_WAIT, now);
        } else {
            up_switch(false, false, -1);
            cc_set(PORT_UP, CC_RD);
            go(u, UP_RD_WAIT, now + MS(3000));
        }
        break;

    case UP_RD_WAIT: {
        sink_want(s, 9000);
        int cc = find(CC_RD, &ra);
        if (cc < 0 || cc != u->cc || up_mv() < 4000) {
            u->cc = (int8_t)cc;
            u->t_db = now + MS(100);
        } else if (expired(now, u->t_db)) {
            up_orientation(cc);
            go(u, UP_SNK, now + MS(500));
            break;
        }
        if (source_ok(s) && (!u->no_pd || expired(now, u->t))) { u->no_pd = false; open_port(u, s, now); }
        break; }

    case UP_SNK:
        sink_want(s, 9000);
        if (up_mv() > 3700) u->t_db = now + MS(5);
        else if (expired(now, u->t_db)) { u->no_pd = false; open_port(u, s, now); break; }
        if (source_ok(s) && !u->no_pd && expired(now, u->t)) open_port(u, s, now);
        break;

    case UP_RP_WAIT: {
        int cc = find(CC_RP, &ra);
        if (!source_ok(s)) { open_port(u, s, now); break; }
        if (cc < 0 || cc != u->cc) { u->cc = (int8_t)cc; u->t_db = now + MS(120); break; }
        if (!expired(now, u->t_db)) break;
        u->vconn = (int8_t)ra;
        u->cable_ma = 3000;
        u->resets = u->drs_tries = 0;
        u->t_floor = now;
        up_orientation(cc);
        go(u, UP_PREP, now + MS(1000));
        break; }

    case UP_PREP:                  /* the charger must be at 5 V and VBUS_UP empty */
        if (sink_mv(s) == 5000 && s->st == SNK_READY && chg_mv() < 5600 && up_mv() < 800
            && expired(now, u->t_floor)) {
            u->tries = 0;
            u->sent = false;
            prl_init(&u->prl, PORT_UP, true, true);
            up_switch(true, false, u->vconn);
            phy_enable(PORT_UP, u->cc);
            u->t_floor = now + MS(60); /* VCONN stable, cable awake */
            if (u->vconn >= 0) go(u, UP_CABLE, now + MS(200));
            else go(u, UP_CAPS, now + MS(100));
        } else if (expired(now, u->t)) { u->fault = true; open_port(u, s, now); }
        break;

    case UP_CABLE:
        if (expired(now, u->t)) { u->tries = 0; go(u, UP_CAPS, now); break; }
        if (u->tries < 3 && expired(now, u->t_floor) && prl_ready(&u->prl)) {
            const uint32_t discover = 0xFF008001u;
            u->tries++;
            u->t_floor = now + MS(45);
            prl_data(&u->prl, SOP_P, D_VDM, &discover, 1, now);
        }
        break;

    case UP_CAPS:
        if (u->sent) {
            if (r == TX_DONE) { u->sent = false; go(u, UP_WAIT_REQ, now + MS(30)); }
            else if (r == TX_FAIL || (prl_ready(&u->prl) && expired(now, u->t + MS(40)))) {
                u->sent = false;
                if (u->contract) hard_reset(u, s, now);
                else if (++u->tries >= N_CAPS) { u->no_pd = true; open_port(u, s, now); }
                else u->t = now + MS(140);
            }
        } else if (expired(now, u->t) && prl_ready(&u->prl)) { u->t = now; send_caps(u, s, now); }
        break;

    case UP_WAIT_REQ:
        if (expired(now, u->t)) hard_reset(u, s, now);
        break;

    case UP_ACCEPT:
        if (!u->sent) {
            if (prl_ctrl(&u->prl, C_ACCEPT, now)) { u->sent = true; u->t = now + MS(60); }
        } else if (r == TX_DONE) {
            u->t_floor = now + MS(30); /* tSrcTransition */
            go(u, UP_TRANS, now + MS(480));
        } else if (r == TX_FAIL || expired(now, u->t)) hard_reset(u, s, now);
        break;

    case UP_TRANS:
        if (!expired(now, u->t_floor)) break;
        sink_want(s, u->req_mv);
        if (sink_mv(s) == u->req_mv && s->st == SNK_READY && near(up_mv(), u->req_mv)) {
            if (prl_ctrl(&u->prl, C_PS_RDY, now)) go(u, UP_RDY_TX, now + MS(60));
        } else if (expired(now, u->t)) hard_reset(u, s, now);
        break;

    case UP_RDY_TX:
        if (r == TX_DONE) {
            if (!u->contract) u->t_drs = now + MS(100);
            u->contract = true;
            u->mv = u->req_mv;
            u->ma = u->req_ma;
            u->resets = 0;
            u->t_oc = now + MS(100);
            u->t_uv = now + MS(20);
            go(u, UP_READY, now);
        } else if (r == TX_FAIL || expired(now, u->t)) hard_reset(u, s, now);
        break;

    case UP_READY:
        if (sink_mv(s) != u->mv) { hard_reset(u, s, now); break; } /* the charger took it back */
        if (!prl_ready(&u->prl)) break;
        if (u->resend || u->seen_caps != s->caps_seq) {
            if (s->st == SNK_READY) { u->tries = 0; u->sent = false; go(u, UP_CAPS, now); }
        } else if (u->prl.dfp && expired(now, u->t_drs)) {
            /* The laptop must be the USB host. If it refuses, data comes before charging. */
            if (u->drs_tries++ >= 5) { u->no_pd = true; open_port(u, s, now); break; }
            if (prl_ctrl(&u->prl, C_DR_SWAP, now)) go(u, UP_DRS, now + MS(60));
        }
        break;

    case UP_DRS:
        if (expired(now, u->t)) { u->t_drs = now + MS(500); go(u, UP_READY, now); }
        break;

    case UP_RESET:
        if (u->t_floor == 0) {             /* received hard reset, tPSHardReset */
            if (!expired(now, u->t)) break;
            if (++u->resets > 3) { u->no_pd = true; u->resets = 0; open_port(u, s, now); break; }
            vbus_off(u, s, now);
        } else if (expired(now, u->t_floor)) go(u, UP_PREP, now + MS(1500));
        break;
    }
}

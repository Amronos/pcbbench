/* Charger port: USB PD 2.0 sink policy engine. */
#include "hub.h"

static void go(sink_t *s, snk_state_t st, uint32_t until) { s->st = st; s->t = until; }

static void drop(sink_t *s)
{
    s->n = s->idx = s->pend = s->reply = 0;
    prl_reset(&s->prl);
}

void sink_init(sink_t *s)
{
    *s = (sink_t){0};
    s->want_mv = 5000;
    prl_init(&s->prl, PORT_CHG, false, false);
    cc_set(PORT_CHG, CC_RD);
    chg_cc_connect(true);
}

/* Highest fixed supply that does not exceed want_mv; position 1 is always 5 V. */
uint8_t sink_pick(const uint32_t *pdo, uint8_t n, uint32_t want_mv)
{
    uint8_t best = 1;
    for (uint8_t i = 1; i < n; i++)
        if (PDO_IS_FIXED(pdo[i]) && PDO_MV(pdo[i]) <= want_mv && PDO_MV(pdo[i]) > PDO_MV(pdo[best - 1]))
            best = (uint8_t)(i + 1);
    return best;
}

void sink_want(sink_t *s, uint32_t mv) { s->want_mv = mv; }
uint32_t sink_mv(const sink_t *s) { return s->idx ? PDO_MV(s->pdo[s->idx - 1]) : 0; }

uint32_t sink_max_mw(const sink_t *s)
{
    uint32_t best = 0;
    if (!s->idx) return 0;
    for (int i = 0; i < s->n; i++)
        if (PDO_IS_FIXED(s->pdo[i])) {
            uint32_t p = PDO_MV(s->pdo[i]) * PDO_MA(s->pdo[i]) / 1000;
            if (p > best) best = p;
        }
    return best;
}

static void request(sink_t *s, uint32_t now)
{
    s->pend = sink_pick(s->pdo, s->n, s->want_mv);
    uint32_t ma = (s->pdo[s->pend - 1] & 0x3FF);
    uint32_t rdo = ((uint32_t)s->pend << 28) | (1u << 25) /* USB capable */ | (1u << 24) | (ma << 10) | ma;
    if (prl_data(&s->prl, SOP, D_REQUEST, &rdo, 1, now)) go(s, SNK_REQ, now + MS(60));
}

static void hard_reset(sink_t *s, uint32_t now)
{
    phy_hard_reset(PORT_CHG);
    drop(s);
    s->resets++;
    go(s, SNK_RESET, now + MS(1500));
}

void sink_hard_reset_rx(sink_t *s, uint32_t now)
{
    if (s->st == SNK_OFF) return;
    drop(s);
    go(s, SNK_RESET, now + MS(1500));
}

void sink_rx(sink_t *s, const pd_msg_t *m, uint32_t now)
{
    if (!prl_rx(&s->prl, m) || m->sop != SOP || s->st == SNK_OFF || s->st == SNK_DEBOUNCE) return;
    uint8_t n = HDR_NDO(m->hdr), t = HDR_TYPE(m->hdr);
    if (HDR_EXT(m->hdr)) { s->reply = C_REJECT; return; }
    if (n) {
        if (t == D_SRC_CAP && PDO_IS_FIXED(m->obj[0])) {
            for (int i = 0; i < n; i++) s->pdo[i] = m->obj[i];
            s->n = n;
            s->caps_seq++;
            s->resets = 0;
            if (s->idx > n) s->idx = 0;
            s->reply = 0;
            request(s, now);
        }
        return; /* VDMs need no answer from a PD 2.0 sink that is not a PD device */
    }
    switch (t) {
    case C_ACCEPT:
        if (s->st == SNK_WAIT_ACCEPT || s->st == SNK_REQ) go(s, SNK_WAIT_RDY, now + MS(500));
        break;
    case C_PS_RDY:
        if (s->st == SNK_WAIT_RDY) { s->idx = s->pend; go(s, SNK_READY, now); }
        break;
    case C_REJECT: case C_WAIT:
        if (s->st == SNK_WAIT_ACCEPT || s->st == SNK_REQ) {
            if (s->idx) go(s, SNK_READY, now + MS(500));    /* keep the old contract, retry later */
            else go(s, SNK_WAIT_CAP, now + MS(600));
        }
        break;
    case C_SOFT_RESET:
        s->reply = C_ACCEPT;
        go(s, SNK_WAIT_CAP, now + MS(600));
        break;
    case C_GET_SNK_CAP: s->reply = C_GET_SNK_CAP; break;
    case C_DR_SWAP: case C_PR_SWAP: case C_VCONN_SWAP: case C_GET_SRC_CAP:
        s->reply = C_REJECT;
        break;
    default: break;                       /* GotoMin and Ping need no action */
    }
}

static int find_rp(int port)
{
    uint8_t v[2];
    cc_read(port, v);
    if (v[0] >= 1 && v[1] == 0) return 0;
    if (v[1] >= 1 && v[0] == 0) return 1;
    return -1;
}

void sink_run(sink_t *s, uint32_t now)
{
    prl_run(&s->prl, now);
    uint32_t mv = chg_mv();

    if (s->st != SNK_OFF && s->st != SNK_DEBOUNCE && s->st != SNK_RESET) {
        /* A sink detects detach by the loss of VBUS. */
        if (mv > 3600) s->t_low = now + MS(5);
        else if (expired(now, s->t_low)) { drop(s); phy_enable(PORT_CHG, -1); go(s, SNK_OFF, now); return; }
    }

    tx_state_t r = s->prl.tx == TX_DONE || s->prl.tx == TX_FAIL ? prl_result(&s->prl) : TX_IDLE;

    if (s->reply && prl_ready(&s->prl) && s->st >= SNK_WAIT_CAP && s->st != SNK_REQ) {
        if (s->reply == C_GET_SNK_CAP) {
            const uint32_t cap = PDO_FIXED(5000, 3000) | (1u << 26);
            prl_data(&s->prl, SOP, D_SNK_CAP, &cap, 1, now);
        } else prl_ctrl(&s->prl, s->reply, now);
        s->reply = 0;
        return;
    }

    switch (s->st) {
    case SNK_OFF:
        s->resets = 0;
        if (mv > 4000 && find_rp(PORT_CHG) >= 0) go(s, SNK_DEBOUNCE, now + MS(100));
        break;
    case SNK_DEBOUNCE: {
        int cc = find_rp(PORT_CHG);
        if (cc < 0 || mv < 4000) go(s, SNK_OFF, now);
        else if (expired(now, s->t)) {
            drop(s);
            s->t_low = now + MS(5);
            phy_enable(PORT_CHG, cc);
            go(s, SNK_WAIT_CAP, now + MS(600));
        }
        break; }
    case SNK_WAIT_CAP:
        if (expired(now, s->t)) {
            if (s->resets >= 2) go(s, SNK_TYPEC, now); /* a charger without PD */
            else hard_reset(s, now);
        }
        break;
    case SNK_REQ:
        if (r == TX_DONE) go(s, SNK_WAIT_ACCEPT, now + MS(30));
        else if (r == TX_FAIL || expired(now, s->t)) hard_reset(s, now);
        break;
    case SNK_WAIT_ACCEPT:
    case SNK_WAIT_RDY:
        if (expired(now, s->t)) hard_reset(s, now);
        break;
    case SNK_READY:
        if (expired(now, s->t) && sink_pick(s->pdo, s->n, s->want_mv) != s->idx && prl_ready(&s->prl))
            request(s, now);
        break;
    case SNK_RESET:
        /* The charger drops VBUS and returns with 5 V and new capabilities. */
        if (expired(now, s->t)) {
            if (mv > 4000) { s->t_low = now + MS(5); go(s, SNK_WAIT_CAP, now + MS(600)); }
            else { phy_enable(PORT_CHG, -1); go(s, SNK_OFF, now); }
        }
        break;
    case SNK_TYPEC: break;
    }
}

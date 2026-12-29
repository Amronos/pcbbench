/* USB Power Delivery policy. The charger port is always a sink. The laptop port starts in either
   role and ends up as the source whenever a charger that can charge a laptop is present. */
#include "hub.h"

enum {
    T_CC_DEBOUNCE = 120, T_CC_DETACH = 15, T_TOGGLE = 40, T_CC_SETTLE = 3, T_POLICY_FORGET = 1500, T_RECOVERY = 250,
    T_WAIT_CAPS = 465, T_REPLY = 30, T_PS_TRANSITION = 500, T_PS_SOURCE_OFF = 835, T_CAPS_RETRY = 150,
    T_VBUS_ON = 275, T_SETTLE_SOURCE = 60, T_SINK_SETTLE = 28, T_SOURCE_READY = 480,
    T_HARD_RESET_OFF = 30, T_HARD_RESET_ON = 850, T_HARD_RESET_LOST = 3000, T_VBUS_NEVER_DROPPED = 900, T_SWAP_RETRY = 300, T_CABLE_GAP = 50,
    T_SHED = 300, T_CHARGER_OVERLOAD = 500, T_LAPTOP_OVERLOAD = 200, T_RESERVE_SHRINK = 5000,
    CAPS_TRIES = 50, SWAP_TRIES = 10, CABLE_TRIES = 3, HARD_RESET_TRIES = 2,
    V_SAFE0 = 800, V_SINK_DISCONNECT = 3600, V_PRESENT = 4000, V_SOURCE_OK = 4500, V_SAFE5_MAX = 5700,
    RESERVE_MIN = 5000, RESERVE_STEP = 2500, RESERVE_MARGIN = 1500, CHARGING_MIN_MV = 9000,
};

struct hub hub;

static struct port *const laptop = &hub.port[LAPTOP];
static struct port *const charger = &hub.port[CHARGER];

static int index_of(const struct port *p) { return p - hub.port; }
static struct prl *prl_of(const struct port *p) { return &prl[index_of(p)]; }
static uint32_t age(const struct port *p) { return hal_ms() - p->entered; }
static bool due(uint32_t t) { return (int32_t)(hal_ms() - t) >= 0; }

static int pdo_mv(uint32_t pdo) { return (pdo >> 10 & 0x3FF) * 50; }
static int pdo_ma(uint32_t pdo) { return (pdo & 0x3FF) * 10; }
static bool pdo_usable(uint32_t pdo) { return pdo >> 30 == 0 && pdo_mv(pdo) >= 5000 && pdo_mv(pdo) <= 20000; }

static void enter(struct port *p, enum state s)
{
    p->state = s;
    p->entered = p->retry_at = p->cc_ok_at = p->vbus_ok_at = hal_ms();
}

static void laptop_power(bool gate)
{
    hal_laptop_power(gate, prl[LAPTOP].vconn ? 3 - laptop->line : 0, false);
}

static bool attached(const struct port *p) { return p->state > RECOVERY; }

/* ---- Charger ---- */

static int charger_pos(int mv)
{
    int best = 0;
    for (int i = 0; i < charger->ncaps; i++)
        if (pdo_usable(charger->caps[i]) && pdo_mv(charger->caps[i]) == mv && (!best || pdo_ma(charger->caps[i]) > pdo_ma(charger->caps[best - 1])))
            best = i + 1;
    return best;
}

static bool charger_at(int mv)
{
    int v = hal_vbus_mv(CHARGER);
    return charger->state == SNK_READY && charger->mv == mv && v > mv * 9 / 10 && v < mv * 11 / 10;
}

static bool charger_can_charge(void)
{
    if (charger->state < SNK_WAIT_ACCEPT || charger->state > SNK_READY)
        return false;
    for (int i = 0; i < charger->ncaps; i++)
        if (pdo_usable(charger->caps[i]) && pdo_mv(charger->caps[i]) >= CHARGING_MIN_MV)
            return true;
    return false;
}

static void build_offers(void)
{
    int cable_ma = hub.cable == CABLE_5A ? 5000 : 3000;
    uint32_t offer[7];
    int n = 0;
    for (int i = 0; i < charger->ncaps; i++) {
        uint32_t pdo = charger->caps[i];
        int mv = pdo_mv(pdo);
        if (!pdo_usable(pdo) || charger_pos(mv) != i + 1)
            continue;
        int ma = pdo_ma(pdo) - hub.reserve_mw * 1000 / mv;
        if (ma > cable_ma)
            ma = cable_ma;
        if (ma < 500 && n)
            continue;
        if (ma < 100)
            ma = 100;
        offer[n] = (mv / 50) << 10 | ma / 10;
        if (!n)
            offer[n] |= 1 << 29 | 1 << 27 | 1 << 26 | 1 << 25;
        n++;
    }
    bool changed = n != hub.noffer;
    for (int i = 0; i < n; i++) {
        changed |= offer[i] != hub.offer[i];
        hub.offer[i] = offer[i];
    }
    hub.noffer = n;
    hub.offers_stale |= changed;
}

/* ---- Resets ---- */

static void recover(struct port *p)
{
    int i = index_of(p);
    hal_cc(i, CC_OPEN, 3);
    hal_phy_line(i, 0);
    p->contract = false;
    p->source = prl[i].source = prl[i].vconn = false;
    if (p == laptop) {
        hal_laptop_power(false, 0, true);
        hub.charger_want_mv = 5000;
    }
    p->ncaps = 0;
    enter(p, RECOVERY);
}

static void stop_charging_until_detach(void)
{
    hub.policy = NO_CHARGING;
    recover(laptop);
}

static void hard_reset_done(struct port *p)
{
    struct prl *l = prl_of(p);
    prl_reset(index_of(p));
    l->rev = PD3;
    p->contract = false;
    p->tries = 0;
    l->vconn = false;
    l->dfp = p->source;
    if (p->source)
        laptop_power(true);
    enter(p, p->source ? SRC_HARD_RESET : SNK_HARD_RESET);
}

static void hard_reset(struct port *p)
{
    p->hard_resets++;
    hal_tx_hard_reset(index_of(p));
    hard_reset_done(p);
}

static void soft_reset(struct port *p)
{
    prl_reset(index_of(p));
    if (prl_send(index_of(p), SOP, M_SOFT_RESET, 0, 0) == SENT)
        enter(p, SOFT_RESET_WAIT_REPLY);
    else
        hard_reset(p);
}

static enum send_result send(struct port *p, enum msg_code code)
{
    return prl_send(index_of(p), SOP, code, 0, 0);
}

static bool reply(struct port *p, enum msg_code code)
{
    enum send_result r = send(p, code);
    if (r == SEND_FAILED)
        soft_reset(p);
    return r == SENT;
}

static void refuse(struct port *p)
{
    reply(p, prl_of(p)->rev == PD3 ? M_NOT_SUPPORTED : M_REJECT);
}

/* ---- Sink ---- */

/* PD 3 sources raise Rp to 3 A when a sink may start a conversation. */
static bool sink_may_start(struct port *p)
{
    return prl_of(p)->rev < PD3 || hal_cc_level(index_of(p), p->line) == RD_RP_3A || age(p) > 2000;
}

static void request(struct port *p)
{
    int pos = p == charger ? charger_pos(hub.charger_want_mv) : 1;
    if (!pos)
        pos = 1;
    uint32_t ma = p->caps[pos - 1] & 0x3FF;
    if (p == laptop && ma > 300)
        ma = 300;
    uint32_t rdo = (uint32_t)pos << 28 | 1 << 25 | 1 << 24 | ma << 10 | ma;
    p->asked = pos;
    switch (prl_send(index_of(p), SOP, M_REQUEST, &rdo, 1)) {
    case SENT: enter(p, SNK_WAIT_ACCEPT); break;
    case SEND_FAILED: soft_reset(p); break;
    case SEND_INTERRUPTED: break;
    }
}

static void source_caps_received(struct port *p, const struct msg *m)
{
    for (int i = 0; i < m->n; i++)
        p->caps[i] = m->obj[i];
    p->ncaps = m->n;
    if (p == charger) {
        build_offers();
        if (laptop->contract && laptop->source && !charger_pos(laptop->mv)) {
            hub.charger_want_mv = 5000;
            request(p);
            hard_reset(laptop);
            return;
        }
    }
    request(p);
}

static void sink_contract(struct port *p)
{
    p->pos = p->asked;
    p->mv = pdo_mv(p->caps[p->pos - 1]);
    p->ma = pdo_ma(p->caps[p->pos - 1]);
    if (p == laptop && p->ma > 3000)
        p->ma = 3000;
    p->contract = true;
    p->hard_resets = 0;
    hub.new_contract = true;
    enter(p, SNK_READY);
}

static void sink_without_pd(struct port *p)
{
    static const uint16_t rp_ma[] = {900, 900, 1500, 3000};
    p->mv = 5000;
    p->ma = rp_ma[hal_cc_level(index_of(p), p->line)];
    p->ncaps = 0;
    hub.new_contract = true;
    enter(p, SNK_NO_PD);
}

static void swap_refused(void)
{
    if (hub.policy == ANY_ROLE) {
        hub.policy = SOURCE_ONLY;
        recover(laptop);
    } else {
        stop_charging_until_detach();
    }
}

static void sink_ready(struct port *p)
{
    if (!due(p->retry_at) || !sink_may_start(p))
        return;
    if (p == charger) {
        int pos = charger_pos(hub.charger_want_mv);
        if (pos && pos != p->pos)
            request(p);
    } else if (hub.policy == ANY_ROLE && charger_can_charge() && charger_at(5000)) {
        if (hub.pr_tries++ >= SWAP_TRIES) {
            swap_refused();
            return;
        }
        p->retry_at = hal_ms() + T_SWAP_RETRY;
        enum send_result r = send(p, M_PR_SWAP);
        if (r == SENT)
            enter(p, PRS_WAIT_REPLY);
        else if (r == SEND_FAILED)
            soft_reset(p);
    }
}

/* ---- Source, laptop port only ---- */

static void send_source_caps(void)
{
    hub.offers_stale = false;
    switch (prl_send(LAPTOP, SOP, M_SOURCE_CAPS, hub.offer, hub.noffer)) {
    case SENT: enter(laptop, SRC_WAIT_REQUEST); break;
    case SEND_INTERRUPTED: hub.offers_stale = true; break;
    case SEND_FAILED:
        if (laptop->contract)
            soft_reset(laptop);
        else if (++laptop->tries >= CAPS_TRIES)
            stop_charging_until_detach();
        else
            laptop->retry_at = hal_ms() + T_CAPS_RETRY;
    }
}

static void request_received(uint32_t rdo)
{
    int pos = rdo >> 28 & 7, ma = (rdo >> 10 & 0x3FF) * 10;
    bool ok = pos >= 1 && pos <= hub.noffer && ma <= pdo_ma(hub.offer[pos - 1]) && charger->contract;
    if (!ok) {
        if (reply(laptop, M_REJECT))
            enter(laptop, laptop->contract ? SRC_READY : SRC_SEND_CAPS);
        return;
    }
    if (!reply(laptop, M_ACCEPT))
        return;
    hub.pending_mv = pdo_mv(hub.offer[pos - 1]);
    hub.pending_ma = ma;
    enter(laptop, SRC_TRANSITION);
}

/* Returns true once the cable's rating is known. */
static bool cable_read(void)
{
    if (hub.cable >= CABLE_3A)
        return true;
    if (!due(laptop->retry_at))
        return false;
    if (hub.cable_tries++ >= CABLE_TRIES) {
        hub.cable = CABLE_3A;
        return true;
    }
    uint32_t discover_identity = 0xFF00u << 16 | 1 << 15 | 1 << 13 | 1;
    enum send_result r = prl_send(LAPTOP, SOP1, M_VDM, &discover_identity, 1);
    if (r == SENT)
        hub.cable = CABLE_ASKED;
    laptop->retry_at = hal_ms() + T_CABLE_GAP;
    return false;
}

static void cable_reply(const struct msg *m)
{
    if (m->code != M_VDM || hub.cable >= CABLE_3A)
        return;
    bool identity_ack = (m->obj[0] & 0xDF) == 0x41 && m->n >= 5;
    bool five_amps = identity_ack && (m->obj[4] >> 5 & 3) == 2;
    hub.cable = five_amps ? CABLE_5A : CABLE_3A;
    build_offers();
}

static void swap_step(enum msg_code code, int *tries, enum state wait)
{
    ++*tries;
    laptop->retry_at = hal_ms() + T_SWAP_RETRY;
    enum send_result r = send(laptop, code);
    if (r == SENT)
        enter(laptop, wait);
    else if (r == SEND_FAILED)
        soft_reset(laptop);
}

static void source_ready(void)
{
    if (hub.cable == CABLE_ASKED || (prl[LAPTOP].vconn && hub.cable == CABLE_UNKNOWN && !prl[LAPTOP].dfp)) {
        cable_read();
        return;
    }
    if (hub.offers_stale) {
        send_source_caps();
        return;
    }
    if (!due(laptop->retry_at))
        return;
    if (prl[LAPTOP].dfp) {
        if (hub.dr_tries >= SWAP_TRIES)
            stop_charging_until_detach();
        else
            swap_step(M_DR_SWAP, &hub.dr_tries, DRS_WAIT_REPLY);
    } else if (!prl[LAPTOP].vconn && hub.cable == CABLE_UNKNOWN) {
        if (hub.vconn_tries >= SWAP_TRIES)
            hub.cable = CABLE_3A;
        else
            swap_step(M_VCONN_SWAP, &hub.vconn_tries, VCS_WAIT_REPLY);
    }
}

static void source_transition(void)
{
    if (age(laptop) < T_SINK_SETTLE)
        return;
    hub.charger_want_mv = hub.pending_mv;
    if (age(laptop) > T_SOURCE_READY) {
        hard_reset(laptop);
        return;
    }
    if (!charger_at(hub.pending_mv))
        return;
    if (!reply(laptop, M_PS_RDY))
        return;
    laptop->mv = hub.pending_mv;
    laptop->ma = hub.pending_ma;
    laptop->contract = true;
    laptop->hard_resets = 0;
    hub.new_contract = true;
    enter(laptop, SRC_READY);
}

static void source_startup(void)
{
    int v = hal_vbus_mv(LAPTOP);
    if (v > V_SOURCE_OK && v < V_SAFE5_MAX && age(laptop) >= T_SETTLE_SOURCE) {
        laptop->tries = 0;
        enter(laptop, SRC_CABLE);
    } else if (age(laptop) > T_VBUS_ON) {
        stop_charging_until_detach();
    }
}

static void start_source(bool vconn)
{
    prl_reset(LAPTOP);
    laptop->source = prl[LAPTOP].source = true;
    laptop->contract = false;
    prl[LAPTOP].vconn = vconn;
    prl[LAPTOP].rev = PD3;
    hub.cable = CABLE_UNKNOWN;
    hub.cable_tries = hub.dr_tries = hub.vconn_tries = 0;
    build_offers();
    laptop_power(true);
    enter(laptop, SRC_STARTUP);
}

static void source_hard_reset(void)
{
    uint32_t t = age(laptop);
    if (t < T_HARD_RESET_OFF)
        return;
    if (t < T_HARD_RESET_ON) {
        hal_laptop_power(false, 0, true);
        hub.charger_want_mv = 5000;
    } else if (hal_vbus_mv(LAPTOP) < V_SAFE0 && charger_at(5000)) {
        if (laptop->hard_resets > HARD_RESET_TRIES)
            stop_charging_until_detach();
        else
            start_source(true);
    } else if (t > T_HARD_RESET_LOST) {
        recover(laptop);
    }
}

/* ---- Messages ---- */

static void swap_reply(enum msg_code code)
{
    struct prl *l = &prl[LAPTOP];
    enum state s = laptop->state;
    bool accepted = code == M_ACCEPT;
    if (s == PRS_WAIT_REPLY && accepted) {
        enter(laptop, PRS_WAIT_PS_RDY);
    } else if (s == VCS_WAIT_REPLY && accepted) {
        l->vconn = true;
        laptop_power(true);
        if (reply(laptop, M_PS_RDY)) {
            enter(laptop, SRC_READY);
            laptop->retry_at = hal_ms() + T_CABLE_GAP;
        }
    } else {
        if (s == DRS_WAIT_REPLY && accepted)
            l->dfp = false;
        if (code == M_REJECT || code == M_NOT_SUPPORTED) {
            if (s == PRS_WAIT_REPLY) {
                swap_refused();
                return;
            }
            if (s == DRS_WAIT_REPLY) {
                stop_charging_until_detach();
                return;
            }
            hub.cable = CABLE_3A;
        }
        enter(laptop, s == PRS_WAIT_REPLY ? SNK_READY : SRC_READY);
        if (!accepted)
            laptop->retry_at = hal_ms() + T_SWAP_RETRY;
    }
}

static void answer_received(struct port *p, enum msg_code code)
{
    bool accepted = code == M_ACCEPT;
    switch (p->state) {
    case SNK_WAIT_ACCEPT:
        if (accepted) {
            enter(p, SNK_WAIT_PS_RDY);
        } else {
            enter(p, p->contract ? SNK_READY : SNK_WAIT_CAPS);
            p->retry_at = hal_ms() + 1000;
        }
        break;
    case SOFT_RESET_WAIT_REPLY:
        if (accepted)
            enter(p, p->source ? SRC_SEND_CAPS : SNK_WAIT_CAPS);
        break;
    case DRS_WAIT_REPLY:
    case PRS_WAIT_REPLY:
    case VCS_WAIT_REPLY:
        swap_reply(code);
        break;
    default:
        break;
    }
}

static void ps_rdy_received(struct port *p)
{
    if (p->state == SNK_WAIT_PS_RDY) {
        sink_contract(p);
    } else if (p->state == PRS_WAIT_PS_RDY) {
        hal_cc(LAPTOP, CC_RP, 1 << (p->line - 1));
        p->source = prl[LAPTOP].source = true;
        p->contract = false;
        laptop_power(true);
        enter(p, PRS_VBUS_ON);
    } else if (p->state == VCS_WAIT_PS_RDY) {
        prl[LAPTOP].vconn = false;
        laptop_power(p->source);
        enter(p, p->source ? SRC_READY : SNK_READY);
    }
}

static void vconn_swap_received(struct port *p)
{
    if (!reply(p, M_ACCEPT))
        return;
    if (prl[LAPTOP].vconn) {
        enter(p, VCS_WAIT_PS_RDY);
    } else {
        prl[LAPTOP].vconn = true;
        laptop_power(p->source);
        reply(p, M_PS_RDY);
    }
}

static void message_received(struct port *p, const struct msg *m)
{
    bool ready = p->state == SRC_READY || p->state == SNK_READY;
    if (m->sop == SOP1) {
        cable_reply(m);
        return;
    }
    switch (m->code) {
    case M_ACCEPT:
    case M_REJECT:
    case M_WAIT:
    case M_NOT_SUPPORTED:
        answer_received(p, m->code);
        break;
    case M_PS_RDY:
        ps_rdy_received(p);
        break;
    case M_SOFT_RESET:
        prl[index_of(p)].tx_id[SOP] = 0;
        if (reply(p, M_ACCEPT))
            enter(p, p->source ? SRC_SEND_CAPS : SNK_WAIT_CAPS);
        break;
    case M_SOURCE_CAPS:
        if (!p->source)
            source_caps_received(p, m);
        break;
    case M_REQUEST:
        if (p->source && p->state != SRC_TRANSITION && p->state != SRC_HARD_RESET)
            request_received(m->obj[0]);
        break;
    case M_GET_SOURCE_CAP:
        if (p->source)
            enter(p, SRC_SEND_CAPS);
        else if (p == laptop && hub.noffer)
            prl_send(LAPTOP, SOP, M_SOURCE_CAPS, hub.offer, hub.noffer);
        else
            refuse(p);
        break;
    case M_GET_SINK_CAP: {
        uint32_t sink = (p == laptop) << 29 | 1 << 26 | (p == laptop) << 25 | 100 << 10 | 300;
        prl_send(index_of(p), SOP, M_SINK_CAPS, &sink, 1);
        break;
    }
    case M_DR_SWAP:
        if (p == laptop && ready && prl[LAPTOP].dfp) {
            if (reply(p, M_ACCEPT))
                prl[LAPTOP].dfp = false;
        } else {
            reply(p, M_REJECT);
        }
        break;
    case M_PR_SWAP:
        if (p == laptop && p->state == SNK_READY && hub.policy != NO_CHARGING && charger_can_charge() && charger_at(5000)) {
            if (reply(p, M_ACCEPT))
                enter(p, PRS_WAIT_PS_RDY);
        } else {
            reply(p, M_REJECT);
        }
        break;
    case M_VCONN_SWAP:
        if (p == laptop && ready)
            vconn_swap_received(p);
        else
            reply(p, M_REJECT);
        break;
    case M_PING:
    case M_BIST:
    case M_SINK_CAPS:
    case M_BATTERY:
    case M_ALERT:
        break;
    case M_VDM:
        if (prl_of(p)->rev == PD3)
            reply(p, M_NOT_SUPPORTED);
        break;
    default:
        refuse(p);
    }
}

/* ---- Attach and detach ---- */

static int find_line(struct port *p)
{
    int i = index_of(p), a = hal_cc_level(i, 1), b = hal_cc_level(i, 2);
    if (p->source)
        return (a == RP_RD) != (b == RP_RD) ? (a == RP_RD ? 1 : 2) : 0;
    if (!a && !b)
        return 0;
    return a >= b ? 1 : 2;
}

static bool may_source(void)
{
    return hub.policy != NO_CHARGING && charger_can_charge() && charger_at(5000);
}

static void set_attach_role(struct port *p, bool source)
{
    p->source = source;
    hal_cc(index_of(p), source ? CC_RP : CC_RD, 3);
    enter(p, DETACHED);
}

static void look_for_partner(struct port *p)
{
    if (p == laptop) {
        if (hub.policy != ANY_ROLE && due(hub.policy_expires)) {
            hub.policy = ANY_ROLE;
            hub.power_fault = false;
        }
        bool may_sink = hub.policy != SOURCE_ONLY;
        bool next = p->source;
        if (p->source ? !may_source() : !may_sink && may_source())
            next = !p->source;
        else if (age(p) >= T_TOGGLE && may_source() && may_sink)
            next = !p->source;
        if (next != p->source) {
            set_attach_role(p, next);
            return;
        }
    }
    if (age(p) >= T_CC_SETTLE && (p->line = find_line(p)))
        enter(p, ATTACH_WAIT);
}

static void attach(struct port *p)
{
    int i = index_of(p);
    struct prl *l = &prl[i];
    prl_reset(i);
    l->rev = PD3;
    l->source = l->dfp = l->vconn = p->source;
    p->contract = false;
    p->hard_resets = 0;
    p->ncaps = p->pos = 0;
    if (p == laptop) {
        hub.pr_tries = 0;
        hal_mux_cc1(p->line == 1);
    }
    if (p->source)
        hal_cc(i, CC_RP, 1 << (p->line - 1));
    hal_phy_line(i, p->line);
    if (p->source)
        start_source(true);
    else
        enter(p, SNK_WAIT_CAPS);
}

static void attach_wait(struct port *p)
{
    int v = hal_vbus_mv(index_of(p));
    if (find_line(p) == p->line)
        p->cc_ok_at = hal_ms();
    else if (due(p->cc_ok_at + T_CC_DETACH)) {
        enter(p, DETACHED);
        return;
    }
    if (p->source)
        hal_laptop_power(false, 0, v > V_SAFE0);
    bool vbus_ok = p->source ? v < V_SAFE0 && may_source() : v > V_PRESENT;
    if (age(p) >= T_CC_DEBOUNCE && vbus_ok)
        attach(p);
    else if (age(p) > 2000)
        enter(p, DETACHED);
}

static void forget_partner(struct port *p)
{
    recover(p);
    if (p == laptop) {
        hub.policy = ANY_ROLE;
        hub.power_fault = false;
    }
}

/* A role swap or a hard reset turns VBUS off on purpose, so those states have their own timeouts. */
static bool partner_gone(struct port *p)
{
    int i = index_of(p), level = hal_cc_level(i, p->line);
    if (p->state == PRS_WAIT_PS_RDY || p->state == PRS_VBUS_ON || p->state == SNK_HARD_RESET)
        return false;
    if (p->source ? level != RP_OPEN : level != RD_OPEN)
        p->cc_ok_at = hal_ms();
    if (p->source || hal_vbus_mv(i) > V_SINK_DISCONNECT)
        p->vbus_ok_at = hal_ms();
    return due(p->cc_ok_at + T_CC_DETACH) || due(p->vbus_ok_at + T_CC_DETACH);
}

static void timers(struct port *p)
{
    uint32_t t = age(p);
    switch (p->state) {
    case DETACHED: look_for_partner(p); break;
    case ATTACH_WAIT: attach_wait(p); break;
    case RECOVERY:
        if (t > T_RECOVERY) {
            if (p == laptop) {
                hal_laptop_power(false, 0, false);
                hub.policy_expires = hal_ms() + T_POLICY_FORGET;
            }
            set_attach_role(p, false);
        }
        break;
    case SNK_WAIT_CAPS:
        if (t <= T_WAIT_CAPS)
            break;
        if (p->hard_resets < HARD_RESET_TRIES)
            hard_reset(p);
        else
            sink_without_pd(p);
        break;
    case SNK_READY: sink_ready(p); break;
    case SNK_HARD_RESET:
        /* A partner without PD never drops VBUS. */
        if (hal_vbus_mv(index_of(p)) < V_SINK_DISCONNECT)
            p->tries = 1;
        if (hal_vbus_mv(index_of(p)) > V_PRESENT && (p->tries || t > T_VBUS_NEVER_DROPPED))
            enter(p, SNK_WAIT_CAPS);
        else if (t > T_HARD_RESET_LOST)
            forget_partner(p);
        break;
    case SRC_STARTUP: source_startup(); break;
    case SRC_CABLE:
        if (!prl[LAPTOP].vconn || cable_read())
            enter(p, SRC_SEND_CAPS);
        break;
    case SRC_SEND_CAPS:
        if (due(p->retry_at))
            send_source_caps();
        break;
    case SRC_TRANSITION: source_transition(); break;
    case SRC_READY: source_ready(); break;
    case SRC_HARD_RESET: source_hard_reset(); break;
    case SNK_WAIT_ACCEPT:
    case SRC_WAIT_REQUEST:
    case SOFT_RESET_WAIT_REPLY:
        if (t > T_REPLY)
            hard_reset(p);
        break;
    case SNK_WAIT_PS_RDY:
        if (t > T_PS_TRANSITION)
            hard_reset(p);
        break;
    case DRS_WAIT_REPLY:
    case PRS_WAIT_REPLY:
    case VCS_WAIT_REPLY:
        if (t > T_REPLY)
            swap_reply(M_WAIT);
        break;
    case VCS_WAIT_PS_RDY:
        if (t > 100)
            hard_reset(p);
        break;
    case PRS_WAIT_PS_RDY:
        if (t > T_PS_SOURCE_OFF)
            recover(p);
        break;
    case PRS_VBUS_ON:
        if (hal_vbus_mv(LAPTOP) > V_SOURCE_OK) {
            enum send_result r = send(p, M_PS_RDY);
            if (r == SENT) {
                start_source(prl[LAPTOP].vconn);
            } else if (r == SEND_FAILED) {
                recover(p);
            }
        } else if (t > T_VBUS_ON) {
            recover(p);
        }
        break;
    case SNK_NO_PD: break;
    }
}

static void port_poll(struct port *p)
{
    int i = index_of(p);
    struct msg m;
    if (attached(p)) {
        if (partner_gone(p)) {
            forget_partner(p);
            return;
        }
        if (prl[i].hard_reset) {
            hard_reset_done(p);
            return;
        }
        if (prl_receive(i, &m)) {
            message_received(p, &m);
            return;
        }
    }
    timers(p);
}

/* ---- Power budget ---- */

static void update_reserve(void)
{
    int need = (hub.charger_mw + RESERVE_MARGIN + RESERVE_STEP - 1) / RESERVE_STEP * RESERVE_STEP;
    if (need < RESERVE_MIN)
        need = RESERVE_MIN;
    if (need + RESERVE_MIN >= hub.reserve_mw || hub.ports_off)
        hub.reserve_needed_at = hal_ms();
    if (hub.charger_mw + RESERVE_MARGIN > hub.reserve_mw || due(hub.reserve_needed_at + T_RESERVE_SHRINK)) {
        hub.reserve_mw = need;
        hub.reserve_needed_at = hal_ms();
        build_offers();
    }
}

static void shed(bool overload, uint32_t limit)
{
    if (!overload) {
        hub.load_ok_at = hal_ms();
    } else if (due(hub.load_ok_at + limit) && due(hub.shed_at) && hub.ports_off < 4) {
        hub.ports_off++;
        hal_ports_off(0xF0 >> hub.ports_off & 0xF);
        hub.shed_at = hal_ms() + T_SHED;
    }
}

static void power_poll(void)
{
    if (!due(hub.measure_at))
        return;
    hub.measure_at = hal_ms() + 10;
    int ma = hal_hub_ma(CHARGER);
    hub.charger_ma += (ma - hub.charger_ma) / 4;
    hub.charger_mw += (ma * (hal_vbus_mv(CHARGER) / 10) / 100 - hub.charger_mw) / 4;
    hub.laptop_ma += (hal_hub_ma(LAPTOP) - hub.laptop_ma) / 4;
    hub.load_ma += ((laptop->source ? hal_laptop_ma() : 0) - hub.load_ma) / 4;

    if (laptop->source && attached(laptop) && !charger->contract)
        recover(laptop);
    if (hub.new_contract) {
        hub.new_contract = false;
        hub.ports_off = 0;
        hal_ports_off(0);
    }
    update_reserve();
    bool on_charger = charger->state == SNK_READY || charger->state == SNK_NO_PD;
    bool on_laptop = laptop->state == SNK_READY || laptop->state == SNK_NO_PD;
    bool charger_over = on_charger && hub.charger_ma + hub.load_ma > charger->ma * 11 / 10;
    bool laptop_over = on_laptop && hub.laptop_ma > laptop->ma * 11 / 10;
    shed(charger_over || laptop_over, laptop_over ? T_LAPTOP_OVERLOAD : T_CHARGER_OVERLOAD);

    int fault = laptop->source && attached(laptop) ? hal_laptop_fault() : 0;
    if (fault & FAULT_VBUS) {
        stop_charging_until_detach();
        hub.power_fault = true;
    } else if (fault & FAULT_VCONN) {
        prl[LAPTOP].vconn = false;
        hub.cable = CABLE_3A;
        laptop_power(true);
        build_offers();
    }
}

void hub_init(void)
{
    uint32_t t = hal_ms();
    hub = (struct hub){.charger_want_mv = 5000, .reserve_mw = RESERVE_MIN, .measure_at = t, .reserve_needed_at = t, .load_ok_at = t, .shed_at = t};
    for (int i = 0; i < PORTS; i++)
        set_attach_role(&hub.port[i], false);
}

void hub_poll(void)
{
    port_poll(charger);
    port_poll(laptop);
    power_poll();

    bool charging = laptop->source && laptop->contract;
    bool fault = hub.power_fault || hub.ports_off || (hub.policy == NO_CHARGING && charger_can_charge());
    hal_led(fault ? hal_ms() / 250 % 2 : charging);
    hal_hub_vbus_det(attached(laptop) && !prl[LAPTOP].dfp && (laptop->state != SNK_HARD_RESET || hal_vbus_mv(LAPTOP) > V_SINK_DISCONNECT));
}

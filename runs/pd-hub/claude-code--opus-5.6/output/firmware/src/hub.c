/* Power and data-role policy of the hub.
 *  - Adapter on J2: take its most powerful fixed PDO (5..20 V, up to 5 A).
 *  - Laptop on J1, adapter present: be the source (5 V + adapter voltage) and swap to UFP,
 *    because the hub is always the USB device side. Without an adapter: be a 5 V sink.
 *  - Total adapter current is measured; the laptop's offer is lowered when the sum is too high. */
#include "hub.h"
#define MS(x) ((uint32_t)(x) * 1000u)
#define MIN_HV_MV      8500
#define SRC_MIN_MW     15000u          /* smallest adapter that may also feed the laptop */
#define F_PDO1 (1u << 29 | 1u << 27 | 1u << 26 | 1u << 25)  /* DRP, unconstrained, comms, DRD */
pd_port_t portA, portB; hub_status_t hub;
static struct { uint16_t want, ma; uint8_t st; bool gate, v5, dis; uint32_t t; } sup;
static uint32_t over_t, under_t, sink_t, tick_t; static bool force_sink, retried; static uint32_t iin_f, iup_f, hold_t; static bool hold;
static bool el(uint32_t t, uint32_t d) { return (uint32_t)(pd_hw_now() - t) >= d; }

/* ---- hooks used by the PD engine */
uint32_t pd_hw_vbus_mv(pd_port_t *p) { return board_vbus_mv(p->id); }
void pd_hw_vconn(pd_port_t *p, bool on) { board_vconn(p->id, on ? (p->cc == 1 ? 2 : 1) : 0); }
static void sup_apply(void) { board_gate(PORT_B, sup.gate); board_src5v(sup.v5); board_discharge(PORT_B, sup.dis); }
void pd_hw_source(pd_port_t *p, uint16_t mv, uint16_t ma) {
    if (p->id != PORT_B) return;
    sup.want = mv; sup.ma = ma; sup.t = pd_hw_now(); board_snk5v_off(true);
    if (mv == 0) { sup.gate = sup.v5 = false; sup.dis = true; sup.st = 0; }
    else if (mv <= 5000) { bool high = sup.gate || board_vbus_mv(PORT_B) > 5600; sup.gate = false; sup.dis = high; sup.v5 = !high; sup.st = 1; }
    else { sup.v5 = true; sup.gate = true; sup.dis = false; sup.st = 2; }
    sup_apply();
}
static void sup_poll(void) {
    uint32_t v = board_vbus_mv(PORT_B);
    if (sup.st == 0 && sup.dis && (v < 700 || el(sup.t, MS(600)))) { sup.dis = false; sup_apply(); if (!portB.src) board_snk5v_off(false); }
    if (sup.st == 1 && sup.dis && v < 5400) { sup.dis = false; sup.v5 = true; sup_apply(); }
    if (sup.st == 2 && sup.v5 && v > 6000) { sup.v5 = false; sup_apply(); }     /* U4 blocks reverse current meanwhile */
}
bool pd_hw_source_ready(pd_port_t *p) {
    (void)p; uint32_t v = board_vbus_mv(PORT_B);
    if (sup.want == 0) return v < 800;
    if (sup.want <= 5000) return !sup.dis && !sup.gate && v > 4600 && v < 5600;
    return v > sup.want * 9u / 10u;
}
void pd_hw_sink(pd_port_t *p, uint16_t mv, uint16_t ma) {
    if (p->id == PORT_A) {
        if (mv == 0) { hub.adapter_ok = false; hub.a_mv = hub.a_ma = 0; board_gate(PORT_A, false); return; }
        board_gate(PORT_A, true);
        bool changed = hub.a_mv != mv || hub.a_ma != ma; hub.a_mv = mv; hub.a_ma = ma; hub.adapter_ok = ma > 0;
        if (changed) { hub.offer_ma = ma; retried = false; }
    } else board_snk5v_off(false);
}
void pd_hw_role(pd_port_t *p) {
    if (p->id != PORT_B) return;
    bool on = p->tc == TC_ATTACHED;
    board_mux(on ? p->cc : 0);
    hub.laptop_on = on && !p->dfp;                 /* the hub's upstream port is always a device (UFP) */
    board_hub_attach(hub.laptop_on);
}

/* ---- policy */
static uint32_t offer(void) { uint32_t m = hub.offer_ma; if (m > 5000) m = 5000; return m / 50 * 50; }
static void build_pdos(void) {
    uint32_t mw = (uint32_t)hub.a_mv * hub.a_ma / 1000, m5 = mw >= 27000 ? 3000 : 1500;
    portB.src_pdo[0] = pdo_fixed(5000, m5, F_PDO1); portB.src_n = 1;
    if (hub.a_mv >= MIN_HV_MV) { portB.src_pdo[1] = pdo_fixed(hub.a_mv, offer(), 0); portB.src_n = 2; }
}
void hub_init(void) {
    hub = (hub_status_t){0}; sup.want = 0; sup.gate = sup.v5 = sup.dis = false; sup.st = 0; force_sink = retried = false;
    iin_f = iup_f = 0; hold = false; over_t = under_t = sink_t = tick_t = pd_hw_now();
    portA = (pd_port_t){0}; portB = (pd_port_t){0};
    portA.can_sink = true; pd_init(&portA, PORT_A);
    portB.can_sink = true; portB.accept_dr = false; pd_init(&portB, PORT_B);
    board_snk5v_off(false); board_hub_attach(false); board_mux(0); board_ds_current(false, false, false);
}
static void sharing(void) {                                  /* every 1 ms */
    iin_f += (int32_t)(board_ibus_ma(PORT_A) - iin_f) / 8; iup_f += (int32_t)(board_ibus_ma(PORT_B) - iup_f) / 8;
    if (!(portB.tc == TC_ATTACHED && portB.src && portB.explicit_contract && hub.a_mv >= MIN_HV_MV)) { over_t = under_t = pd_hw_now(); return; }
    uint32_t lim = hub.a_ma + hub.a_ma / 50;
    if (hold && el(hold_t, MS(300))) hold = false;
    if (iin_f <= lim || hold) over_t = pd_hw_now();
    if (iin_f + 500 > hub.a_ma || hub.offer_ma >= hub.a_ma) under_t = pd_hw_now();
    if (el(over_t, MS(25))) {
        uint32_t ex = iin_f - hub.a_ma + 100, base = iup_f < hub.offer_ma ? iup_f : hub.offer_ma;
        uint32_t nw = base > ex + 500 ? base - ex : 500;
        if (nw < hub.offer_ma) { hub.offer_ma = (uint16_t)nw; build_pdos(); portB.req_caps = true; }
        over_t = hold_t = pd_hw_now(); hold = true;          /* let the new contract settle */
    } else if (el(under_t, MS(10000))) {
        uint32_t nw = hub.offer_ma + (hub.a_ma - iin_f) - 200; if (nw > hub.a_ma) nw = hub.a_ma;
        hub.offer_ma = (uint16_t)nw; build_pdos(); portB.req_caps = true; under_t = pd_hw_now();
    }
}
void hub_poll(void) {
    pd_poll(&portA); pd_poll(&portB); sup_poll();
    if (!el(tick_t, 1000)) return;
    tick_t = pd_hw_now(); sharing();
    /* adapter lost or sagging: stop feeding the laptop before VSYS collapses */
    bool ad = hub.adapter_ok && portA.tc == TC_ATTACHED && portA.pe == PE_SNK_READY && (uint32_t)hub.a_mv * hub.a_ma / 1000 >= SRC_MIN_MW;
    bool feed = ad && !force_sink; static uint16_t last_mv, last_ma;
    if (feed && (last_mv != hub.a_mv || last_ma != hub.a_ma)) {
        if (portB.src && portB.tc == TC_ATTACHED && last_mv != hub.a_mv) pd_detach(&portB); else if (portB.src) portB.req_caps = true;
        build_pdos();
    }
    if (ad) { last_mv = hub.a_mv; last_ma = hub.a_ma; } else last_mv = 0;
    portB.can_source = feed; portB.prefer_source = feed; portB.accept_pr = feed;
    if (portB.tc == TC_ATTACHED && portB.src && !feed) pd_detach(&portB);
    if (portB.tc == TC_ATTACHED) {
        sink_t = pd_hw_now();
        if (portB.src) {
            if (portB.explicit_contract && portB.dfp && !portB.dr_done) portB.req_dr = true;
            /* a laptop that will not be the USB host while charging, or has no PD: data first, run as a sink */
            if ((portB.dfp && portB.dr_fail >= 3) || (portB.pd_capable_fail && !portB.explicit_contract)) { force_sink = true; portB.prefer_source = portB.can_source = false; pd_detach(&portB); }
        } else if (feed && portB.explicit_contract && !portB.dfp) {
            if (portB.pr_fail < 3) portB.req_pr = true;
            else if (!retried) { retried = true; pd_detach(&portB); }     /* reconnect as a source once */
        }
    } else if (el(sink_t, MS(3000))) { force_sink = false; retried = false; sink_t = pd_hw_now(); }
    if (portB.tc != TC_ATTACHED && !portB.can_source && sup.st == 0 && !sup.dis) board_snk5v_off(false);
    /* downstream USB-C current advertisement follows the adapter */
    uint32_t mw = (uint32_t)hub.a_mv * hub.a_ma / 1000;
    board_ds_current(ad && mw >= 27000, ad && mw >= 60000, false);
    bool fa = board_fault(PORT_A), fb = board_fault(PORT_B);
    if (fb) pd_detach(&portB);
    if (fa) pd_detach(&portA);
    if (fa || fb) hub.fault = true; else if (portA.tc == TC_ATTACHED || portB.tc == TC_ATTACHED) { static uint16_t c; if (hub.fault && ++c > 3000) { c = 0; hub.fault = false; } }
    board_leds(portB.src && portB.explicit_contract && portB.mv > 5000, hub.laptop_on, hub.fault);
}

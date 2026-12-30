/* PC simulation of the hub firmware (pd.c + hub.c) against a modelled adapter, laptop and cable.
 * Peers are written independently of pd.c: they build and check raw PD frames. */
#include "../src/hub.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
static uint32_t now; static int fails; static bool verbose;
#define CHECK(c, m) do { if (!(c)) { printf("    FAIL t=%.1f ms: %s\n", now / 1000.0, m); fails++; } } while (0)
/* ---------- electrical model */
static struct { double vin, vup, vsys; bool gA, gB, disB, v5, s5off, hubatt; uint8_t vconnB, mux; double hub_ma, lap_ma; bool ds3a; } E;
/* ---------- peer model (one per port) */
typedef struct {
    bool present, is_adapter; bool src, dfp; uint8_t rev; int cc;
    uint32_t pdo[7]; int n; bool pd, drs_ok, prs_ok, drp, emark5;
    uint8_t txid, state; int8_t rxid; uint32_t t, vt; double vbus; uint32_t got[7]; int gn; uint32_t rdo; bool contract; double mv, ma;
    uint8_t wait; uint8_t q[30]; int ql; uint32_t qt; bool gc_ok; int caps_seen, req_seen, drs, prs, hr; uint8_t pend; uint32_t pt; double want_ma; bool offv;
    int gc_miss;
} peer_t;
static peer_t P[2]; static pd_port_t *HP[2] = { &portA, &portB }; static uint8_t hpull[2]; static int drop_pct;
/* frames in flight, hub -> peer and peer -> hub */
typedef struct { bool used; uint32_t at; int port; bool tohub; uint8_t sop, len, d[30]; bool hr; } fr_t; static fr_t F[32];
static void put(int port, bool tohub, uint8_t sop, const uint8_t *d, int len, bool hr) {
    if (!hr && drop_pct && rand() % 100 < drop_pct) return;
    for (int i = 0; i < 32; i++) if (!F[i].used) { F[i] = (fr_t){ true, now + 500 + 34u * (uint32_t)len, port, tohub, sop, (uint8_t)len, {0}, hr }; if (d) memcpy(F[i].d, d, (size_t)len); return; }
}
static uint16_t ph(peer_t *q, int type, int n, int id) { return (uint16_t)(type | q->dfp << 5 | q->rev << 6 | q->src << 8 | id << 9 | n << 12); }
static void ptx(int port, int type, const uint32_t *o, int n) {
    peer_t *q = &P[port]; uint8_t b[30]; uint16_t h = ph(q, type, n, q->txid); b[0] = (uint8_t)h; b[1] = (uint8_t)(h >> 8);
    for (int i = 0; i < n; i++) memcpy(b + 2 + 4 * i, &o[i], 4);
    memcpy(q->q, b, 30); q->ql = 2 + 4 * n; q->qt = now; q->wait = 1; q->gc_miss = 0; put(port, true, SOP, b, q->ql, false);
}
static void prx(int port, uint8_t sop, const uint8_t *d, int len) {
    peer_t *q = &P[port]; uint16_t h; memcpy(&h, d, 2); int type = h & 31, n = h >> 12 & 7, id = h >> 9 & 7;
    if (len != 2 + 4 * n) { CHECK(0, "bad frame length"); return; }
    if (sop == SOP_P) {                                      /* cable e-marker */
        CHECK(!(h & 0x100), "port must not set cable-plug bit");
        if (type == M_GOODCRC && !n) return;
        if (!E.vconnB || !q->emark5) return;
        CHECK(E.vconnB != q->cc, "VCONN on the CC wire"); uint16_t g = (uint16_t)(M_GOODCRC | 1 << 6 | 1 << 8 | id << 9); put(port, true, SOP_P, (uint8_t *)&g, 2, false);
        uint32_t r[5] = { 0xFF008041u, 3u << 27 | 0x1234, 0, 0, 2u << 5 | 1 }; uint8_t b[22]; uint16_t hh = (uint16_t)(D_VDM | 1 << 6 | 1 << 8 | 5 << 12); memcpy(b, &hh, 2); memcpy(b + 2, r, 20);
        now += 900; put(port, true, SOP_P, b, 22, false); now -= 900; return;
    }
    if (!q->pd) return;
    if (type == M_GOODCRC && !n) { if (q->wait && id == q->txid) { q->wait = 0; q->txid = (q->txid + 1) & 7; if (q->pend == 30) { q->pend = 0; q->dfp = !q->dfp; } } return; }
    CHECK((h >> 8 & 1) == !q->src, "power role bit"); CHECK((h >> 5 & 1) == !q->dfp || type == M_SOFT_RESET || q->pend == 30, "data role bit"); if ((h >> 5 & 1) != !q->dfp && verbose) printf("  role: type %d n %d dfp %d pend %d\n", type, n, q->dfp, q->pend);
    uint16_t g = ph(q, M_GOODCRC, 0, id); put(port, true, SOP, (uint8_t *)&g, 2, false);
    if (!n && type == M_SOFT_RESET) { q->rxid = -1; q->txid = 0; }
    if (q->rxid == id) return;
    q->rxid = (int8_t)id;
    uint32_t o[7]; memcpy(o, d + 2, 4u * (unsigned)n);
    if (verbose) printf("  %9.2f ms hub->%s type %d n %d %08x\n", now / 1000.0, port ? "laptop" : "adapter", type, n, n ? o[0] : 0);
    q->pt = now + 1200;
    if (n) {
        if (type == D_SRC_CAP) { q->caps_seen++; memcpy(q->got, o, sizeof o); q->gn = n; q->pend = 1; }
        else if (type == D_REQUEST) { q->req_seen++; q->rdo = o[0]; int s = o[0] >> 28; CHECK(q->src && s >= 1 && s <= q->n, "request index"); CHECK((o[0] >> 10 & 1023) <= (q->pdo[s - 1] & 1023), "request above offer"); q->pend = 2; }
        else if (type == D_VDM) q->pend = 0;
        return;
    }
    switch (type) {
    case M_ACCEPT: if (q->wait) { q->wait = 0; q->txid = (q->txid + 1) & 7; } break;   /* reply implies delivery */
    case M_PS_RDY: if (q->state == 5) { q->state = 0; q->txid = 0; q->rxid = -1; } else { int s = q->rdo >> 28; q->contract = true; q->mv = ((q->got[s - 1] >> 10) & 1023) * 50.0; q->ma = (q->rdo >> 10 & 1023) * 10.0;
            CHECK(E.vup > q->mv * 0.89 && E.vup < q->mv * 1.06, "PS_RDY before the supply settled"); } break;
    case M_DR_SWAP: q->drs++; q->pend = q->drs_ok ? 3 : 4; break;
    case M_PR_SWAP: q->prs++; q->pend = q->prs_ok ? 5 : 4; break;
    case M_SOFT_RESET: q->pend = 6; break;
    default: break;
    }
}
static void peer_poll(int port) {
    peer_t *q = &P[port]; if (!q->present || !q->pd) return;
    if (q->wait && now - q->qt > 2600) { if (++q->gc_miss > 2) q->wait = 0, q->txid = (q->txid + 1) & 7; else { q->qt = now; put(port, true, SOP, q->q, q->ql, false); } }
    if (q->pend && q->pend != 30 && (int32_t)(now - q->pt) >= 0 && !q->wait) {
        int k = q->pend; q->pend = 0;
        if (k == 1) { int b = 0; uint32_t best = 0; for (int i = 0; i < q->gn; i++) { uint32_t w = (q->got[i] >> 10 & 1023) * (q->got[i] & 1023); if (w > best) best = w, b = i; }
            uint32_t c = q->got[b] & 1023; uint32_t r = (uint32_t)(b + 1) << 28 | 1u << 25 | c << 10 | c; q->rdo = r; ptx(port, D_REQUEST, &r, 1); }
        else if (k == 2) { ptx(port, M_ACCEPT, 0, 0); q->state = 1; q->t = now; }
        else if (k == 3) { ptx(port, M_ACCEPT, 0, 0); q->pend = 30; }
        else if (k == 4) ptx(port, q->rev == 2 ? M_NOT_SUPPORTED : M_REJECT, 0, 0);
        else if (k == 5) { ptx(port, M_ACCEPT, 0, 0); q->state = 4; q->t = now; }
        else if (k == 6) { ptx(port, M_ACCEPT, 0, 0); if (q->src) q->state = 0, q->t = now; }
    }
    if (q->src && q->state == 0 && !q->contract && q->pd && now - q->t > 150000 && HP[port]->tc == TC_ATTACHED && !q->wait) { q->t = now; ptx(port, D_SRC_CAP, q->pdo, q->n); }
    if (q->state == 1 && now - q->t > 60000 && !q->wait) { int s = q->rdo >> 28; q->vbus = (q->pdo[s - 1] >> 10 & 1023) * 50.0; q->state = 2; q->t = now; }
    if (q->state == 2 && now - q->t > 20000) { ptx(port, M_PS_RDY, 0, 0); q->contract = true; q->mv = q->vbus; q->state = 3; }
    if (q->state == 4 && now - q->t > 35000 && !q->wait) { q->vbus = 0; if (E.vup < 700) { q->src = false; ptx(port, M_PS_RDY, 0, 0); q->state = 5; q->contract = false; } }
}
/* ---------- hooks */
uint32_t pd_hw_now(void) { return now; }
void pd_hw_tx(pd_port_t *p, uint8_t sop, const uint8_t *d, uint8_t len) { if (P[p->id].present) put(p->id, false, sop, d, len, false); }
void pd_hw_tx_hard_reset(pd_port_t *p) { peer_t *q = &P[p->id]; q->hr++; q->txid = 0; q->rxid = -1; q->contract = false; q->state = 0; q->pend = 0; q->wait = 0; q->t = now + 900000; if (q->src) { q->vt = now; q->offv = true; } if (!p->src && 0) {} q->dfp = q->src; }
void pd_hw_pull(pd_port_t *p, uint8_t u) { hpull[p->id] = u; }
void pd_hw_polarity(pd_port_t *p, uint8_t cc, bool on) { (void)p; (void)cc; (void)on; }
void pd_hw_cc(pd_port_t *p, uint8_t *a, uint8_t *b) {
    peer_t *q = &P[p->id]; uint8_t c = CC_OPEN, o = CC_OPEN; uint8_t u = hpull[p->id];
    if (q->present) { if (u == PULL_RD) { if (q->src) c = CC_RP_3A0; } else if (u != PULL_OPEN) { if (!q->src) c = CC_RD; if (q->emark5) o = CC_RA; } }
    *a = q->cc == 1 ? c : o; *b = q->cc == 1 ? o : c;
}
uint32_t board_vsys_mv(void) { return (uint32_t)E.vsys; }
uint32_t board_vbus_mv(uint8_t k) { return (uint32_t)(k ? E.vup : E.vin); }
static double iup(void) { peer_t *q = &P[1]; if (!E.gB || !q->contract || q->src) return 0; double w = q->want_ma; return w < q->ma ? w : q->ma; }
uint32_t board_ibus_ma(uint8_t k) { double u = iup(); return (uint32_t)(k ? u : u + E.hub_ma); }
void board_gate(uint8_t k, bool on) { if (k) E.gB = on; else E.gA = on; }
void board_discharge(uint8_t k, bool on) { if (k) E.disB = on; }
void board_vconn(uint8_t k, uint8_t cc) { if (k) E.vconnB = cc; }
void board_src5v(bool on) { E.v5 = on; }
void board_snk5v_off(bool off) { E.s5off = off; }
void board_hub_attach(bool on) { E.hubatt = on; }
void board_mux(uint8_t cc) { E.mux = cc; }
void board_ds_current(bool a, bool b, bool c) { (void)a; (void)c; E.ds3a = b; }
void board_leds(bool a, bool b, bool c) { (void)a; (void)b; (void)c; }
bool board_fault(uint8_t k) { (void)k; return false; }
static void phys(void) {                                     /* 50 us step */
    double t = P[0].present ? P[0].vbus : 0; E.vin += (t - E.vin) * 0.05; if (!P[0].present && E.vin < 100) E.vin = 0;
    double tg; peer_t *q = &P[1];
    if (q->offv) { q->vbus = 0; if (now - q->vt > 700000) q->offv = false, q->vbus = 5000; }
    bool lapsrc = q->present && q->src && q->vbus > 0;
    if (E.gB) tg = E.vsys; else if (E.v5 && E.vsys > 4500) tg = 5100; else if (lapsrc) tg = q->vbus; else tg = -1;
    if (tg >= 0) { if (tg > E.vup || E.disB || E.gB) E.vup += (tg - E.vup) * 0.05; else E.vup -= E.vup * 0.0005; } else E.vup -= E.vup * (E.disB ? 0.02 : 0.004);
    CHECK(!(E.gB && lapsrc), "two sources on the laptop VBUS"); CHECK(!(E.v5 && lapsrc), "5 V source against laptop VBUS");
    double vs = E.gA ? E.vin : 0; if (!E.s5off && E.vup > vs && E.vup < 6000) vs = E.vup; E.vsys += (vs - E.vsys) * 0.05;
    if (E.vup > 5700 && !E.s5off && !E.gB) CHECK(0, "bus-powered path open at high voltage");
}
static void run(double ms) {
    for (uint32_t e = now + (uint32_t)(ms * 1000); (int32_t)(e - now) > 0; now += 50) {
        phys();
        for (int i = 0; i < 32; i++) if (F[i].used && (int32_t)(now - F[i].at) >= 0) { fr_t f = F[i]; F[i].used = false; if (!P[f.port].present) continue; if (f.tohub) pd_rx_frame(HP[f.port], f.sop, f.d, f.len); else prx(f.port, f.sop, f.d, f.len); }
        peer_poll(0); peer_poll(1); hub_poll();
        static uint32_t seen; if (P[1].present) seen = now;
        if (E.hubatt) CHECK(!portB.dfp && now - seen < 20000, "hub attached while not a UFP");
    }
}
static void reset(void) { memset(&E, 0, sizeof E); memset(P, 0, sizeof P); memset(F, 0, sizeof F); now += 1000000; hub_init(); E.gA = true; drop_pct = 0; }
static void adapter(int w) {
    peer_t *q = &P[0]; *q = (peer_t){ .present = true, .is_adapter = true, .src = true, .dfp = true, .rev = 2, .cc = 1, .pd = w > 15, .vbus = 5000, .rxid = -1, .t = now + 200000 };
    int i = 0; q->pdo[i++] = pdo_fixed(5000, 3000, 0);
    if (w >= 27) q->pdo[i++] = pdo_fixed(9000, 3000, 0);
    if (w >= 45) q->pdo[i++] = pdo_fixed(15000, 3000, 0);
    if (w >= 60) q->pdo[i++] = pdo_fixed(20000, (uint32_t)(w * 50), 0);
    q->pdo[i++] = 0xC0DC213Cu;                               /* a PPS APDO the hub must skip */
    q->n = i;
}
static void laptop(int cc, bool pd, bool drs, bool prs, bool src, bool e5, int rev) { P[1] = (peer_t){ .present = true, .cc = cc, .pd = pd, .drs_ok = drs, .prs_ok = prs, .src = src, .dfp = src, .emark5 = e5, .rev = (uint8_t)rev, .rxid = -1, .vbus = src ? 5000 : 0, .n = 1, .pdo = { pdo_fixed(5000, 3000, 1u << 29) }, .want_ma = 5000, .t = now + 200000 }; }
/* a real laptop is a dual-role port: follow the hub's pull */
static void drp(void) { peer_t *q = &P[1]; if (portB.tc != TC_ATTACHED) { bool s = hpull[1] == PULL_RD || hpull[1] == PULL_OPEN; if (s != q->src || !s) { q->src = q->dfp = s; q->contract = false; q->state = 0; q->pend = 0; q->txid = 0; q->rxid = -1; q->t = now + 200000; q->wait = 0; } q->vbus = (hpull[1] == PULL_RD) ? 5000 : 0; } }
static void rund(double ms) { for (double i = 0; i < ms; i += 1) { drp(); run(1); } }
static void title(const char *s) { printf("%s\n", s); }
int main(int c, char **v) {
    (void)v; verbose = c > 1;
    title("1. 100 W adapter alone: 20 V / 5 A contract, PPS entry skipped");
    reset(); adapter(100); E.hub_ma = 300; run(2500);
    CHECK(hub.a_mv == 20000 && hub.a_ma == 5000 && hub.adapter_ok, "adapter contract"); CHECK(P[0].contract && E.vsys > 19500, "VSYS at 20 V"); CHECK(P[0].hr == 0, "unexpected hard reset");
    for (int cc = 1; cc <= 2; cc++) {
        printf("2.%d laptop with 5 A cable, CC%d: charging at 20 V, hub becomes UFP\n", cc, cc);
        reset(); adapter(100); E.hub_ma = 100; run(2000); laptop(cc, true, true, true, false, true, 2); P[1].want_ma = 3000; run(3000);
        CHECK(portB.src && !portB.dfp && portB.explicit_contract, "source + UFP"); CHECK(P[1].mv == 20000 && P[1].ma == 5000, "laptop contract 20 V 5 A"); CHECK(E.hubatt && E.mux == cc, "data path"); CHECK(E.gB && !E.v5 && E.s5off, "power switches"); CHECK(P[1].hr == 0, "hard reset");
    }
    title("3. 3 A cable (no e-marker): offer limited to 3 A");
    reset(); adapter(100); run(2000); laptop(1, true, true, true, false, false, 2); run(3500); CHECK(P[1].ma == 3000 && P[1].mv == 20000, "3 A limit"); CHECK(E.hubatt, "data path");
    title("4. power sharing: laptop 4.9 A + hub 1.2 A must fall back below 5 A total");
    reset(); adapter(100); E.hub_ma = 1200; run(2000); laptop(1, true, true, true, false, true, 2); P[1].want_ma = 4900; run(4000);
    CHECK(iup() + E.hub_ma <= 5000, "total within adapter rating"); CHECK(iup() > 3300, "laptop still gets a useful share"); printf("    laptop %.0f mA + hub %.0f mA, offer changes %d\n", iup(), E.hub_ma, P[1].caps_seen - 1);
    CHECK(E.hubatt && P[1].hr == 0, "data undisturbed"); E.hub_ma = 200; run(25000); printf("    hub load removed: laptop %.0f mA\n", iup()); CHECK(iup() > 4500, "offer recovers"); CHECK(iup() + E.hub_ma <= 5100, "still in limits");
    title("5. bus-powered: laptop sources 5 V, no adapter");
    reset(); laptop(2, true, true, true, true, false, 2); run(2500); CHECK(!portB.src && !portB.dfp && E.hubatt && E.mux == 2, "sink UFP"); CHECK(E.vsys > 4500 && !E.v5 && !E.gB, "powered from the laptop");
    title("6. adapter plugged in while bus-powered: power role swap, data stays connected");
    adapter(100); { int lost = 0; for (int i = 0; i < 5000; i++) { run(1); if (!E.hubatt) lost++; } CHECK(lost == 0, "data link dropped"); } CHECK(portB.src && portB.explicit_contract && P[1].mv == 20000, "charging after swap"); CHECK(P[1].prs >= 1, "PR_Swap used");
    title("7. same, but the laptop refuses PR_Swap: one reconnect as a source");
    reset(); laptop(1, true, true, false, true, false, 1); rund(2500); CHECK(E.hubatt, "attached"); adapter(65); rund(9000); CHECK(portB.src && !portB.dfp && P[1].mv == 20000 && P[1].ma <= 3250, "charging after reconnect"); CHECK(E.hubatt, "data");
    title("8. adapter removed while charging: supply to the laptop stops, returns to sink");
    P[0].present = false; rund(3000); CHECK(!portB.src && !E.gB && !E.v5, "source off"); CHECK(E.hubatt, "bus-powered data (the real board restarts here)");
    title("9. laptop refuses DR_Swap: fall back to data without charging");
    reset(); adapter(100); run(2000); laptop(1, true, false, false, false, true, 2); rund(12000); CHECK(!portB.src && !portB.dfp && E.hubatt, "data as sink");
    title("10. laptop without USB PD");
    reset(); adapter(100); run(2000); laptop(1, false, false, false, false, false, 2); rund(20000); CHECK(!portB.src && E.hubatt, "data as sink");
    title("11. small adapters: 45 W (15 V), 27 W (9 V), 15 W without PD");
    reset(); adapter(45); run(2000); laptop(1, true, true, true, false, false, 2); run(3500); CHECK(hub.a_mv == 15000 && P[1].mv == 15000 && E.hubatt, "45 W");
    reset(); adapter(27); run(2000); laptop(1, true, true, true, false, false, 2); run(3500); CHECK(hub.a_mv == 9000 && P[1].mv == 9000 && E.hubatt, "27 W");
    reset(); adapter(15); run(4000); CHECK(hub.a_mv == 5000 && hub.a_ma == 3000, "15 W Type-C"); laptop(1, true, true, true, false, false, 2); rund(6000); CHECK(E.hubatt, "data on 15 W");
    title("12. laptop unplugged: VBUS off and discharged");
    reset(); adapter(100); run(2000); laptop(1, true, true, true, false, true, 2); run(3000); P[1].present = false; run(400); CHECK(E.vup < 800 && !E.gB && !E.v5 && !E.hubatt && !E.vconnB, "safe after unplug");
    title("13. 10 % of all frames lost, 40 random runs");
    { int good = 0; for (int s = 0; s < 40; s++) { srand((unsigned)s); reset(); drop_pct = 10; adapter(100); run(3000); laptop(1 + s % 2, true, true, true, false, true, 1 + s % 2); run(9000); if (portB.src && portB.explicit_contract && E.hubatt && P[1].mv == 20000) good++; } printf("    %d of 40 reached charging + data\n", good); CHECK(good >= 38, "robustness"); }
    printf(fails ? "\n%d check(s) FAILED\n" : "\nAll checks passed\n", fails); return fails != 0;
}

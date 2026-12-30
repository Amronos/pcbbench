/* Sharing of the charger between laptop and hub. */
#include "hub.h"

uint32_t hub_reserve_mw = 5000;

void hub_init(hub_t *h, uint32_t now)
{
    hub_reserve_mw = 5000;
    h->t_up = h->t_down = now;
    sink_init(&h->chg);
    up_init(&h->up, now);
}

void hub_rx(hub_t *h, int port, const pd_msg_t *m, uint32_t now)
{
    if (port == PORT_CHG) sink_rx(&h->chg, m, now);
    else up_rx(&h->up, &h->chg, m, now);
}

void hub_hard_reset(hub_t *h, int port, uint32_t now)
{
    if (port == PORT_CHG) sink_hard_reset_rx(&h->chg, now);
    else up_hard_reset_rx(&h->up, now);
}

/* The hub's share follows its measured draw in 5 W steps: up within 0.2 s, down after 10 s. */
static void share(hub_t *h, uint32_t now)
{
    uint32_t mw = chg_mv() * sys_ma() / 1000;
    uint32_t need = (mw + 1500 + 4999) / 5000 * 5000;
    if (need < 5000) need = 5000;
    if (need > 45000) need = 45000;
    if (need <= hub_reserve_mw) h->t_up = now + MS(200);
    if (need >= hub_reserve_mw) h->t_down = now + MS(10000);
    if (expired(now, h->t_up) || expired(now, h->t_down)) {
        hub_reserve_mw = need;
        h->t_up = now + MS(200);
        h->t_down = now + MS(10000);
        h->up.resend = h->up.contract;
    }
}

void hub_run(hub_t *h, uint32_t now)
{
    sink_run(&h->chg, now);
    share(h, now);
    up_run(&h->up, &h->chg, now);

    /* 1.5 A per USB-C port (instead of 900 mA) needs a charger with room for it. */
    uint32_t max = sink_max_mw(&h->chg), lap = h->up.mv * h->up.ma / 1000;
    c_ports_1a5(sink_mv(&h->chg) >= 9000 && max >= lap + 20000);

    bool charger = h->chg.st >= SNK_WAIT_CAP;
    led_charge(h->up.contract || (charger && (now >> 19 & 1)));  /* steady: charging */
}

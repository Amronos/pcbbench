#include "pd.h"

#define T_RECEIVE 1100u /* us, GoodCRC must arrive within tReceive */
#define N_RETRY   3u    /* PD 2.0 nRetryCount */

void prl_reset(prl_t *p)
{
    p->tx = TX_IDLE;
    p->tx_id[0] = p->tx_id[1] = 0;
    p->rx_id[0] = p->rx_id[1] = 0xFF;
}

void prl_init(prl_t *p, int port, bool src, bool dfp)
{
    p->port = port;
    p->src = src;
    p->dfp = dfp;
    prl_reset(p);
}

bool prl_ready(const prl_t *p) { return p->tx == TX_IDLE; }

bool prl_data(prl_t *p, uint8_t sop, uint8_t type, const uint32_t *obj, uint8_t n, uint32_t now)
{
    if (!prl_ready(p)) return false;
    uint16_t h = (uint16_t)(type | (1u << 6) /* revision 2.0 */ | ((uint16_t)n << 12)
                            | ((uint16_t)p->tx_id[sop] << 9));
    if (sop == SOP) h |= (uint16_t)((p->dfp ? 1u << 5 : 0) | (p->src ? 1u << 8 : 0));
    p->out.hdr = h;
    p->out.sop = sop;
    for (int i = 0; i < n; i++) p->out.obj[i] = obj[i];
    p->retry = 0;
    p->t_tx = now + MS(20); /* give up if the line never becomes free */
    p->tx = TX_WAIT_LINE;
    prl_run(p, now);
    return true;
}

bool prl_ctrl(prl_t *p, uint8_t type, uint32_t now) { return prl_data(p, SOP, type, 0, 0, now); }

void prl_run(prl_t *p, uint32_t now)
{
    if (p->tx == TX_WAIT_CRC && expired(now, p->t_tx)) {
        if (p->retry++ >= N_RETRY) {
            p->tx_id[p->out.sop] = (p->tx_id[p->out.sop] + 1) & 7;
            p->tx = TX_FAIL;
            return;
        }
        p->t_tx = now + MS(20);
        p->tx = TX_WAIT_LINE;
    }
    if (p->tx == TX_WAIT_LINE) {
        if (phy_send(p->port, &p->out)) {
            /* 64 bit preamble + 20 bit SOP + 10 bits per 2 header, 4n data and
             * 4 CRC bytes + EOP at 270 kbit/s, then tReceive */
            p->t_tx = now + (90u + 10u * (6u + 4u * HDR_NDO(p->out.hdr))) * 37u / 10u + T_RECEIVE;
            p->tx = TX_WAIT_CRC;
        } else if (expired(now, p->t_tx)) {
            p->tx = TX_FAIL;
        }
    }
}

tx_state_t prl_result(prl_t *p)
{
    tx_state_t r = p->tx;
    if (r == TX_DONE || r == TX_FAIL) p->tx = TX_IDLE;
    return r;
}

bool prl_rx(prl_t *p, const pd_msg_t *m)
{
    uint8_t s = m->sop, id = HDR_ID(m->hdr);
    if (s > SOP_P) return false;
    if (HDR_NDO(m->hdr) == 0 && HDR_TYPE(m->hdr) == C_GOODCRC && !HDR_EXT(m->hdr)) {
        if (p->tx == TX_WAIT_CRC && s == p->out.sop && id == p->tx_id[s]) {
            p->tx_id[s] = (p->tx_id[s] + 1) & 7;
            p->tx = TX_DONE;
        }
        return false;
    }
    if (HDR_NDO(m->hdr) == 0 && HDR_TYPE(m->hdr) == C_SOFT_RESET) {
        prl_reset(p);
        p->rx_id[s] = id;
        return true;
    }
    if (p->rx_id[s] == id) return false; /* retransmission */
    p->rx_id[s] = id;
    /* An unsolicited message discards ours if it is still waiting to go out. */
    if (s == SOP && p->tx == TX_WAIT_LINE) p->tx = TX_IDLE;
    return true;
}

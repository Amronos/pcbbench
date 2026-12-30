#include "prl.h"

enum { TX_IDLE, TX_BUSY, TX_SENT, TX_DISCARDED };
enum { TX_TIMEOUT_US = 4000, GOODCRC_TIMEOUT_US = 1100, ACK_VALID = 0x80 };

struct prl prl[PORTS];

void prl_reset(int port)
{
    struct prl *p = &prl[port];
    uint32_t s = hal_lock();
    p->tx_id[SOP] = p->tx_id[SOP1] = 0;
    p->rx_id[SOP] = p->rx_id[SOP1] = -1;
    p->tail = p->head;
    p->hard_reset = false;
    hal_unlock(s);
}

static uint16_t header(const struct prl *p, int sop, int type, int id, int n)
{
    uint16_t h = type | p->rev << 6 | id << 9 | n << 12;
    if (sop == SOP)
        h |= p->dfp << 5 | p->source << 8;
    return h;
}

void prl_on_frame(int port, int sop, const uint8_t *f, int len)
{
    struct prl *p = &prl[port];
    if (len < 2)
        return;
    uint16_t h = f[0] | f[1] << 8;
    int type = h & 31, id = h >> 9 & 7, n = h >> 12 & 7;
    bool extended = h >> 15;
    if (len != 2 + 4 * n)
        return;
    /* On SOP' only the cable plug talks to us, and only while we supply VCONN. */
    if (sop == SOP1 && (!p->vconn || !(h & 1 << 8)))
        return;
    if (!n && !extended && type == M_GOODCRC) {
        p->acked = ACK_VALID | sop << 3 | id;
        return;
    }
    uint16_t ack = header(p, sop, M_GOODCRC, id, 0);
    hal_tx(port, sop, (uint8_t[]){ack, ack >> 8}, 2);

    if (!n && !extended && type == M_SOFT_RESET)
        p->rx_id[sop] = -1;
    if (p->rx_id[sop] == id)
        return;
    p->rx_id[sop] = id;
    uint8_t next = (p->head + 1) % 4;
    if (next == p->tail)
        return;
    struct msg *m = &p->queue[p->head];
    m->sop = sop;
    m->n = n;
    m->code = type + (extended ? M_EXTENDED : n ? M_DATA : 0);
    for (int i = 0; i < n; i++, f += 4)
        m->obj[i] = f[2] | f[3] << 8 | f[4] << 16 | (uint32_t)f[5] << 24;
    if (sop == SOP)
        p->rev = (h >> 6 & 3) >= PD3 ? PD3 : PD2;
    p->head = next;
}

void prl_on_tx_end(int port, bool sent)
{
    if (prl[port].tx == TX_BUSY)
        prl[port].tx = sent ? TX_SENT : TX_DISCARDED;
}

void prl_on_hard_reset(int port)
{
    prl[port].hard_reset = true;
}

bool prl_receive(int port, struct msg *m)
{
    struct prl *p = &prl[port];
    if (p->tail == p->head)
        return false;
    *m = p->queue[p->tail];
    p->tail = (p->tail + 1) % 4;
    return true;
}

enum send_result prl_send(int port, int sop, enum msg_code code, const uint32_t *obj, int n)
{
    struct prl *p = &prl[port];
    uint8_t f[30];
    int id = p->tx_id[sop], tries = p->rev == PD3 ? 3 : 4;
    uint16_t h = header(p, sop, code & 31, id, n);
    f[0] = h;
    f[1] = h >> 8;
    for (int i = 0; i < 4 * n; i++)
        f[2 + i] = obj[i / 4] >> 8 * (i % 4);

    while (tries--) {
        uint32_t s = hal_lock();
        if (p->head != p->tail || p->hard_reset) {
            /* An answer can arrive even though the GoodCRC for our message was lost. */
            bool went_out = p->tx == TX_SENT && !p->hard_reset;
            p->tx = TX_IDLE;
            hal_unlock(s);
            if (!went_out)
                return SEND_INTERRUPTED;
            p->tx_id[sop] = (id + 1) & 7;
            return SENT;
        }
        p->acked = 0;
        p->tx = TX_BUSY;
        if (!hal_tx(port, sop, f, 2 + 4 * n))
            p->tx = TX_DISCARDED;
        hal_unlock(s);

        uint32_t t = hal_us();
        while (p->tx == TX_BUSY && hal_us() - t < TX_TIMEOUT_US)
            hal_wait();
        t = hal_us();
        while (hal_us() - t < GOODCRC_TIMEOUT_US) {
            if (p->acked == (ACK_VALID | sop << 3 | id)) {
                p->tx = TX_IDLE;
                p->tx_id[sop] = (id + 1) & 7;
                return SENT;
            }
            hal_wait();
        }
    }
    p->tx = TX_IDLE;
    p->tx_id[sop] = (id + 1) & 7;
    return SEND_FAILED;
}

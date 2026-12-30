#pragma once
#include "hal.h"

enum { SOP, SOP1 };
enum { PD2 = 1, PD3 = 2 };

/* Control messages use their own number. Data and extended messages are offset so one code names any message. */
enum msg_code {
    M_GOODCRC = 1, M_ACCEPT = 3, M_REJECT, M_PING, M_PS_RDY, M_GET_SOURCE_CAP, M_GET_SINK_CAP,
    M_DR_SWAP, M_PR_SWAP, M_VCONN_SWAP, M_WAIT, M_SOFT_RESET, M_NOT_SUPPORTED = 16,
    M_DATA = 32, M_SOURCE_CAPS = M_DATA + 1, M_REQUEST, M_BIST, M_SINK_CAPS, M_BATTERY, M_ALERT, M_VDM = M_DATA + 15,
    M_EXTENDED = 64,
};

enum send_result { SENT, SEND_FAILED, SEND_INTERRUPTED };

struct msg {
    uint8_t sop, code, n;
    uint32_t obj[7];
};

struct prl {
    uint8_t rev;
    bool source, dfp, vconn;
    uint8_t tx_id[2];
    volatile int8_t rx_id[2];
    volatile uint8_t acked, tx, head, tail;
    volatile bool hard_reset;
    struct msg queue[4];
};

extern struct prl prl[PORTS];

void prl_reset(int port);
enum send_result prl_send(int port, int sop, enum msg_code code, const uint32_t *obj, int n);
bool prl_receive(int port, struct msg *m);

/* Called from the UCPD interrupt. */
void prl_on_frame(int port, int sop, const uint8_t *frame, int len);
void prl_on_tx_end(int port, bool sent);
void prl_on_hard_reset(int port);

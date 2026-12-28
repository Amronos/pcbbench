/* USB Power Delivery 2.0 message layer shared by both ports.
 * Portable C: no hardware access, so the same code runs in the host tests. */
#ifndef PD_H
#define PD_H
#include <stdbool.h>
#include <stdint.h>

#define MS(x) ((uint32_t)(x) * 1000u)

enum { SOP = 0, SOP_P = 1 };

/* control messages */
enum { C_GOODCRC = 1, C_GOTOMIN, C_ACCEPT, C_REJECT, C_PING, C_PS_RDY, C_GET_SRC_CAP,
       C_GET_SNK_CAP, C_DR_SWAP, C_PR_SWAP, C_VCONN_SWAP, C_WAIT, C_SOFT_RESET };
/* data messages */
enum { D_SRC_CAP = 1, D_REQUEST, D_BIST, D_SNK_CAP, D_VDM = 15 };

#define HDR_TYPE(h) ((h) & 0x1Fu)
#define HDR_NDO(h)  (((h) >> 12) & 7u)
#define HDR_ID(h)   (((h) >> 9) & 7u)
#define HDR_EXT(h)  (((h) >> 15) & 1u)

/* fixed supply PDO */
#define PDO_IS_FIXED(p) (((p) >> 30) == 0)
#define PDO_MV(p) ((((p) >> 10) & 0x3FFu) * 50u)
#define PDO_MA(p) (((p) & 0x3FFu) * 10u)
#define PDO_FIXED(mv, ma) ((((uint32_t)(mv) / 50u) << 10) | ((uint32_t)(ma) / 10u))

typedef struct {
    uint16_t hdr;
    uint8_t  sop;
    uint32_t obj[7];
} pd_msg_t;

/* Physical layer, one per port (UCPD on the board, a simulator in the tests).
 * phy_send returns false while the transmitter or the line is busy.
 * The PHY itself answers every good message with GoodCRC. */
bool phy_send(int port, const pd_msg_t *m);
void phy_hard_reset(int port);

typedef enum { TX_IDLE, TX_WAIT_LINE, TX_WAIT_CRC, TX_DONE, TX_FAIL } tx_state_t;

typedef struct {
    int        port;
    bool       src, dfp;               /* roles written in our headers */
    uint8_t    tx_id[2], rx_id[2];     /* rx_id 0xFF: nothing received yet */
    tx_state_t tx;
    uint8_t    retry;
    uint32_t   t_tx;
    pd_msg_t   out;
} prl_t;

void prl_init(prl_t *p, int port, bool src, bool dfp);
void prl_reset(prl_t *p);
bool prl_ready(const prl_t *p);
/* start a message; false if one is still in flight */
bool prl_ctrl(prl_t *p, uint8_t type, uint32_t now);
bool prl_data(prl_t *p, uint8_t sop, uint8_t type, const uint32_t *obj, uint8_t n, uint32_t now);
void prl_run(prl_t *p, uint32_t now);
/* A TX_DONE / TX_FAIL result is reported once. */
tx_state_t prl_result(prl_t *p);
/* true if the message is new and must be handled by the policy engine */
bool prl_rx(prl_t *p, const pd_msg_t *m);

static inline bool expired(uint32_t now, uint32_t t) { return (int32_t)(now - t) >= 0; }
#endif

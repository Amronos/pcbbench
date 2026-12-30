/* USB Type-C / USB Power Delivery port engine (PD 2.0 / 3.x fixed supplies).
 * Portable: no hardware access; the board layer supplies the pd_hw_* calls. */
#ifndef PD_H
#define PD_H
#include <stdint.h>
#include <stdbool.h>
#define PD_MAX_OBJ 7

enum { SOP = 0, SOP_P = 1 };
enum { CC_OPEN = 0, CC_RA, CC_RD, CC_RP_DEF, CC_RP_1A5, CC_RP_3A0 };
enum { PULL_OPEN = 0, PULL_RD, PULL_RP_1A5, PULL_RP_3A0 };
/* control messages */
enum { M_GOODCRC = 1, M_GOTOMIN, M_ACCEPT, M_REJECT, M_PING, M_PS_RDY, M_GET_SRC_CAP, M_GET_SNK_CAP,
       M_DR_SWAP, M_PR_SWAP, M_VCONN_SWAP, M_WAIT, M_SOFT_RESET, M_NOT_SUPPORTED = 16 };
/* data messages */
enum { D_SRC_CAP = 1, D_REQUEST = 2, D_BIST = 3, D_SNK_CAP = 4, D_VDM = 15 };

typedef enum { TC_UNATTACHED, TC_ATTACH_WAIT, TC_ATTACHED, TC_RECOVERY } tc_state_t;
typedef enum {
    PE_OFF, PE_SRC_STARTUP, PE_SRC_CABLE, PE_SRC_SEND_CAPS, PE_SRC_WAIT_REQ, PE_SRC_TRANSITION, PE_SRC_POWER,
    PE_SRC_READY, PE_SNK_WAIT_CAPS, PE_SNK_WAIT_ACCEPT, PE_SNK_WAIT_PSRDY, PE_SNK_READY, PE_WAIT_DR, PE_WAIT_PR,
    PE_PR_WAIT_OFF, PE_PR_VBUS_ON, PE_PR_SRC_OFF, PE_PR_SRC_WAIT, PE_SOFT_RESET, PE_HARD_RESET, PE_HARD_RESET_SRC_OFF
} pe_state_t;

typedef struct pd_port {
    /* configuration */
    uint8_t  id;
    bool     can_source, can_sink;      /* Type-C role options */
    uint32_t src_pdo[PD_MAX_OBJ]; uint8_t src_n;
    bool     accept_dr, accept_pr;      /* answer to swap requests from the partner */
    /* Type-C */
    tc_state_t tc; bool pull_rp, prefer_source; uint8_t cc; uint8_t partner_rp; bool vconn_need;
    uint32_t tc_t, det_t;
    /* roles */
    bool src, dfp; uint8_t rev;         /* rev: header field, 1 = PD2.0, 2 = PD3.x */
    /* protocol layer */
    volatile uint8_t tx_state; volatile bool tx_ok; uint8_t tx_sop, tx_len, tx_try; uint8_t tx_buf[30]; uint32_t tx_t;
    uint8_t txid[2]; int8_t rxid[2];
    volatile uint8_t rxq_w, rxq_r; struct { uint8_t sop, len, d[30]; } rxq[4];
    volatile bool hard_rx; uint8_t gcrc[2];
    /* policy engine */
    pe_state_t pe; uint32_t pe_t; uint8_t caps_cnt, hr_cnt, step; bool pe_new;
    bool explicit_contract; uint8_t sel; uint32_t rdo; uint32_t partner_pdo[PD_MAX_OBJ]; uint8_t partner_n;
    uint16_t mv, ma;                    /* present contract */
    bool cable_done; uint8_t cable_try; bool cable_5a;
    bool req_dr, req_pr, req_caps; bool dr_done; uint8_t dr_fail, pr_fail; bool pd_partner; bool pd_capable_fail;
    pe_state_t after_soft; uint32_t dr_t; bool cap_mismatch;
    uint32_t ams_t; bool ams_hold;
} pd_port_t;

void pd_init(pd_port_t *p, uint8_t id);
void pd_poll(pd_port_t *p);             /* call often (<200 us) */
void pd_detach(pd_port_t *p);           /* error recovery: open CC, drop power, start again */
/* called by the PHY, may be interrupt context */
void pd_rx_frame(pd_port_t *p, uint8_t sop, const uint8_t *d, uint8_t len);
void pd_rx_hard_reset(pd_port_t *p);
static inline uint32_t pdo_fixed(uint32_t mv, uint32_t ma, uint32_t flags) { return flags | (mv / 50) << 10 | ma / 10; }
static inline uint32_t pdo_mv(uint32_t o) { return ((o >> 10) & 0x3FF) * 50; }
static inline uint32_t pdo_ma(uint32_t o) { return (o & 0x3FF) * 10; }

/* hardware / policy hooks */
uint32_t pd_hw_now(void);                                  /* microseconds, free running */
void     pd_hw_tx(pd_port_t *p, uint8_t sop, const uint8_t *d, uint8_t len);
void     pd_hw_tx_hard_reset(pd_port_t *p);
void     pd_hw_pull(pd_port_t *p, uint8_t pull);
void     pd_hw_polarity(pd_port_t *p, uint8_t cc, bool rx_on);   /* cc = 1, 2; 0 = none */
void     pd_hw_cc(pd_port_t *p, uint8_t *cc1, uint8_t *cc2);
uint32_t pd_hw_vbus_mv(pd_port_t *p);
void     pd_hw_vconn(pd_port_t *p, bool on);
void     pd_hw_source(pd_port_t *p, uint16_t mv, uint16_t ma);   /* 0 = off (and discharge) */
bool     pd_hw_source_ready(pd_port_t *p);
void     pd_hw_sink(pd_port_t *p, uint16_t mv, uint16_t ma);     /* contract reached; 0 = none */
void     pd_hw_role(pd_port_t *p);                               /* attach, detach or role change */
#endif

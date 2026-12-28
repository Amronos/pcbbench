/* Power policy: charger port (sink), laptop port (source / plain device). */
#ifndef HUB_H
#define HUB_H
#include "pd.h"

enum { PORT_CHG = 0, PORT_UP = 1 };
typedef enum { CC_OPEN, CC_RD, CC_RP } cc_mode_t;

/* Services of the board layer. The tests provide their own versions. */
void     cc_set(int port, cc_mode_t mode);
void     cc_read(int port, uint8_t v[2]);        /* raw comparator level, 0..3 */
void     phy_enable(int port, int cc);           /* 0 = CC1, 1 = CC2, -1 = off */
void     up_switch(bool gate, bool discharge, int vconn_cc); /* vconn_cc -1: off */
void     up_orientation(int cc);                 /* SuperSpeed mux, then hub reset */
void     chg_cc_connect(bool on);                /* TCPP01: MCU takes over CC */
uint32_t chg_mv(void);
uint32_t up_mv(void);
uint32_t up_ma(void);                            /* through the upstream switch */
uint32_t iup_ma(void);                           /* hub draw from VBUS_UP */
uint32_t sys_ma(void);                           /* hub draw from the charger */
void     c_ports_1a5(bool on);
void     led_charge(bool on);
void     led_fault(bool on);

/* ---- charger port ---- */
typedef enum { SNK_OFF, SNK_DEBOUNCE, SNK_WAIT_CAP, SNK_REQ, SNK_WAIT_ACCEPT, SNK_WAIT_RDY,
               SNK_READY, SNK_RESET, SNK_TYPEC } snk_state_t;
typedef struct {
    prl_t       prl;
    snk_state_t st;
    uint32_t    t, t_low;
    uint32_t    pdo[7];
    uint8_t     n, idx, pend;      /* contract / requested position, 1-based; 0 none */
    uint8_t     resets, reply;
    uint32_t    want_mv;
    uint32_t    caps_seq;          /* counts Source_Capabilities received */
} sink_t;
void     sink_init(sink_t *s);
void     sink_run(sink_t *s, uint32_t now);
void     sink_rx(sink_t *s, const pd_msg_t *m, uint32_t now);
void     sink_hard_reset_rx(sink_t *s, uint32_t now);
void     sink_want(sink_t *s, uint32_t mv);
uint32_t sink_mv(const sink_t *s);     /* contract voltage, 0 without a contract */
uint32_t sink_max_mw(const sink_t *s);
uint8_t  sink_pick(const uint32_t *pdo, uint8_t n, uint32_t want_mv);

/* ---- laptop port ---- */
typedef enum { UP_OPEN, UP_RD_WAIT, UP_SNK, UP_RP_WAIT, UP_PREP, UP_CABLE, UP_CAPS, UP_WAIT_REQ,
               UP_ACCEPT, UP_TRANS, UP_RDY_TX, UP_READY, UP_DRS, UP_RESET } up_state_t;
typedef struct {
    prl_t      prl;
    up_state_t st;
    uint32_t   t, t_db, t_oc, t_uv, t_drs, t_floor;
    int8_t     cc, vconn;
    bool       no_pd;              /* this laptop must be served as a plain device */
    bool       contract, resend, sent;
    uint8_t    tries, resets, drs_tries, reply;
    uint16_t   cable_ma;
    uint32_t   pdo[7];
    uint8_t    n;
    uint32_t   req_mv, req_ma, mv, ma;
    uint32_t   seen_caps;
    bool       fault;
} upport_t;
void up_init(upport_t *u, uint32_t now);
void up_run(upport_t *u, sink_t *s, uint32_t now);
void up_rx(upport_t *u, sink_t *s, const pd_msg_t *m, uint32_t now);
void up_hard_reset_rx(upport_t *u, uint32_t now);
/* Offer to the laptop: the charger's fixed supplies less the hub's share. */
uint8_t offer_build(const uint32_t *chg, uint8_t n, uint32_t reserve_mw, uint32_t cable_ma,
                    uint32_t *out);

/* ---- whole hub ---- */
typedef struct {
    sink_t   chg;
    upport_t up;
    uint32_t reserve_mw, t_up, t_down;
} hub_t;
extern uint32_t hub_reserve_mw;
void hub_init(hub_t *h, uint32_t now);
void hub_run(hub_t *h, uint32_t now);
void hub_rx(hub_t *h, int port, const pd_msg_t *m, uint32_t now);
void hub_hard_reset(hub_t *h, int port, uint32_t now);
#endif

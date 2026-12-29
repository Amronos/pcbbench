#pragma once
#include "prl.h"

enum state {
    DETACHED, ATTACH_WAIT, RECOVERY,
    SNK_WAIT_CAPS, SNK_WAIT_ACCEPT, SNK_WAIT_PS_RDY, SNK_READY, SNK_NO_PD, SNK_HARD_RESET,
    SRC_STARTUP, SRC_CABLE, SRC_SEND_CAPS, SRC_WAIT_REQUEST, SRC_TRANSITION, SRC_READY, SRC_HARD_RESET,
    DRS_WAIT_REPLY, PRS_WAIT_REPLY, PRS_WAIT_PS_RDY, PRS_VBUS_ON, VCS_WAIT_REPLY, VCS_WAIT_PS_RDY,
    SOFT_RESET_WAIT_REPLY,
};

enum cable { CABLE_UNKNOWN, CABLE_ASKED, CABLE_3A, CABLE_5A };

/* What the current laptop connection still lets us try. */
enum policy { ANY_ROLE, SOURCE_ONLY, NO_CHARGING };

struct port {
    enum state state;
    uint32_t entered, retry_at, cc_ok_at, vbus_ok_at;
    int line;
    bool source, contract;
    uint32_t caps[7];
    int ncaps, pos, asked;
    int mv, ma;
    int tries, hard_resets;
};

struct hub {
    struct port port[PORTS];
    enum policy policy;
    uint32_t policy_expires;
    enum cable cable;
    int cable_tries, dr_tries, pr_tries, vconn_tries;
    int charger_want_mv;
    int pending_mv, pending_ma;
    uint32_t offer[7];
    int noffer;
    bool offers_stale, new_contract;
    int ports_off;
    bool power_fault;
    int reserve_mw;
    int charger_ma, charger_mw, laptop_ma, load_ma;
    uint32_t measure_at, reserve_needed_at, load_ok_at, shed_at;
};

extern struct hub hub;

void hub_init(void);
void hub_poll(void);

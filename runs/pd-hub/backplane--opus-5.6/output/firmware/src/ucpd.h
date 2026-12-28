#ifndef UCPD_H
#define UCPD_H
#include "pd.h"
typedef struct { uint8_t port; bool hard_reset; pd_msg_t m; } phy_event_t;
void ucpd_init(void);
bool ucpd_event(phy_event_t *e);
#endif

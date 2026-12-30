/* Hub policy: adapter port A (J2, sink) and laptop port B (J1, source or sink) */
#ifndef HUB_H
#define HUB_H
#include "pd.h"
enum { PORT_A = 0, PORT_B = 1 };
enum { GATE_OFF = 0, GATE_ON = 1 };
extern pd_port_t portA, portB;
typedef struct {
    uint16_t a_mv, a_ma;       /* adapter contract */
    uint16_t offer_ma;         /* current offered to the laptop at the adapter voltage */
    bool adapter_ok, laptop_on, fault;
} hub_status_t;
extern hub_status_t hub;
void hub_init(void);
void hub_poll(void);
/* board layer */
uint32_t board_vsys_mv(void);
uint32_t board_vbus_mv(uint8_t port);
uint32_t board_ibus_ma(uint8_t port);
void board_gate(uint8_t port, bool on);        /* A: consumer FETs, B: provider FETs */
void board_discharge(uint8_t port, bool on);
void board_vconn(uint8_t port, uint8_t cc);    /* 0 = off */
void board_src5v(bool on);                     /* U4: 5 V to the laptop */
void board_snk5v_off(bool off);                /* U5: block the bus-powered path */
void board_hub_attach(bool on);                /* USB7206C VBUS_DET */
void board_mux(uint8_t cc);                    /* 0 = off */
void board_ds_current(bool a1a5, bool c1_3a, bool c2_3a);
void board_leds(bool charging, bool host, bool fault);
bool board_fault(uint8_t port);                /* protection flag of the port, cleared by reading */
#endif

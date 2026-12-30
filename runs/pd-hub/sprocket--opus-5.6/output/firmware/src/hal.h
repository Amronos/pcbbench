#pragma once
#include <stdbool.h>
#include <stdint.h>

enum { LAPTOP, CHARGER, PORTS };
enum cc_mode { CC_OPEN, CC_RD, CC_RP };
/* Line levels as the UCPD reports them, which depend on our own role. */
enum { RD_OPEN, RD_RP_USB, RD_RP_1A5, RD_RP_3A };
enum { RP_RA, RP_RD, RP_OPEN };
enum { FAULT_VCONN = 1, FAULT_VBUS = 2 };

uint32_t hal_us(void);
uint32_t hal_ms(void);
void hal_wait(void);
uint32_t hal_lock(void);
void hal_unlock(uint32_t state);

void hal_cc(int port, enum cc_mode mode, int lines);
int hal_cc_level(int port, int line);
void hal_phy_line(int port, int line);
bool hal_tx(int port, int sop, const uint8_t *frame, int len);
void hal_tx_hard_reset(int port);

/* vconn_line is 0 for off, else the CC pin that carries VCONN. */
void hal_laptop_power(bool gate, int vconn_line, bool discharge);
int hal_laptop_fault(void);

int hal_vbus_mv(int port);
int hal_hub_ma(int port);
int hal_laptop_ma(void);

void hal_mux_cc1(bool cc1);
void hal_hub_vbus_det(bool on);
void hal_ports_off(unsigned mask);
void hal_led(bool on);

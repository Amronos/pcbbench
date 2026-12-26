/* USB-C hub PD controller: hardware-independent interface.
 * pd.c holds the protocol and policy; board.c (STM32G0B1) and test/test_pd.c (host simulation) implement hal_*. */
#ifndef PD_H
#define PD_H
#include <stdbool.h>
#include <stdint.h>

enum { CHG, UP, NPORT };                         /* J1 charger input, J2 laptop port */
enum { SOP, SOP1, NSOP };                        /* SOP, SOP' (cable plug) */
enum cc_mode { CC_OPEN, CC_RD, CC_RP };          /* Rp advertises 3 A unless hal_rp_ng() */
enum sw { SW_BUCKIN, SW_HV, SW_SRC5, SW_SINK, SW_BUCK, SW_DISCH, SW_VCONN, SW_VCONN1, SW_VCONN2,
          SW_MUX_ON, SW_MUX_CC1, SW_VBUS_DET, SW_HUB_RUN, SW_PORTS_1A5, SW_LED_PD, SW_LED_FAULT, NSW };
enum sense { V_CHG, V_UP, V_5V, I_HV, I_BUCK, NSENSE };                 /* mV, mA */
enum good { PG_BUCKIN, PG_HV, PG_SRC5, PG_BUCK, OK_VCONN, OK_TPD, NGOOD };

/* provided by the board */
uint32_t hal_ms(void);
uint32_t hal_us(void);
void hal_lock(void);
void hal_unlock(void);
void hal_sw(enum sw s, bool on);
int  hal_sense(enum sense s);
bool hal_good(enum good g);
void hal_cc(int port, enum cc_mode m, int cc);   /* cc: 0 both lines, 1 or 2 only that line */
void hal_rp_ng(int port, bool ng);               /* source: Rp 1.5 A = "sink must not start" */
int  hal_cc_level(int port, int cc);             /* 0..3, meaning depends on Rd or Rp (RM0444 table 248) */
void hal_rx(int port, bool on, int cc);
void hal_tx(int port, int sop, const uint8_t *d, int n);   /* answers with pd_tx_done_isr() */
bool hal_tx_busy(int port);
void hal_tx_hard_reset(int port);

/* provided by pd.c */
void pd_init(void);
void pd_task(void);                              /* call continuously, at least every 0.3 ms */
void pd_rx_isr(int port, int sop, const uint8_t *d, int n);
void pd_hard_reset_isr(int port);
void pd_tx_done_isr(int port, bool sent);

struct pd_info { int chg_mv, chg_ma, up_mv, up_ma; bool up_src, up_dfp, usb_on; int cable_ma, reserve_ma, state[NPORT]; };
void pd_info(struct pd_info *i);
#endif

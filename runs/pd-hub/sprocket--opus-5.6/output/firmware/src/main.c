#include "hub.h"
#include "hw.h"

int main(void)
{
    hw_enter_dfu_if_requested();
    hw_init();
    hub_init();
    for (;;) {
        hub_poll();
        hw_feed_watchdog();
    }
}

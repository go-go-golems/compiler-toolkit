// modtime_port.c — the port's part of the time module (extmod/modtime.c includes it): the wall clock through WASI

#include <time.h>

#include "py/obj.h"
#include "shared/timeutils/timeutils.h"

// the local time, which is UTC: a WASI command has no time zone
static void mp_time_localtime_get(timeutils_struct_time_t *tm) {
    timeutils_seconds_since_epoch_to_struct_time(mp_hal_time_ns() / 1000000000ULL, tm);
}

// seconds since the Epoch, as a float
static mp_obj_t mp_time_time_get(void) {
    return mp_obj_new_float((mp_float_t)mp_hal_time_ns() / 1e9);
}

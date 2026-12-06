/* sys/time.h — ctk-c's C library: gettimeofday over WASI's realtime clock, and utimes (WASI hosts here cannot set
   times: ENOSYS) (libc/src/posixtime.c) */
#ifndef __CTK_SYS_TIME_H
#define __CTK_SYS_TIME_H
#include <sys/types.h>
#include <time.h>

struct timeval {
  time_t tv_sec;
  suseconds_t tv_usec;
};
struct timezone {
  int tz_minuteswest;
  int tz_dsttime;
};
int gettimeofday(struct timeval *tv, void *tz);
int utimes(const char *path, const struct timeval times[2]);
#endif

/* posixtime.c — POSIX's clocks and calendar calls on WASI (CTK-011, for QuickJS): clock_gettime and gettimeofday over
   clock_time_get, nanosleep by watching the monotonic clock (the hosts have no poll_oneoff), gmtime_r and localtime_r
   (local time is UTC: no time zone data), and utimes, which no host here supports. */
#include <errno.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>
#include "__libc.h"

int clock_gettime(clockid_t id, struct timespec *ts) {
  uint64_t t = 0;
  int e = __wasi_clock_time_get(id, 1, &t);
  if (e) {
    errno = e;
    return -1;
  }
  ts->tv_sec = (time_t)(t / 1000000000u);
  ts->tv_nsec = (long)(t % 1000000000u);
  return 0;
}

int clock_getres(clockid_t id, struct timespec *ts) {
  if (id < 0 || id > CLOCK_THREAD_CPUTIME_ID) {
    errno = EINVAL;
    return -1;
  }
  if (ts) {
    ts->tv_sec = 0;
    ts->tv_nsec = 1;
  }
  return 0;
}

int gettimeofday(struct timeval *tv, void *tz) {
  (void)tz;
  uint64_t t = 0;
  if (__wasi_clock_time_get(0, 1000, &t) != 0) t = 0;
  if (tv) {
    tv->tv_sec = (time_t)(t / 1000000000u);
    tv->tv_usec = (suseconds_t)(t / 1000u % 1000000u);
  }
  return 0;
}

int nanosleep(const struct timespec *req, struct timespec *rem) {
  if (!req || req->tv_nsec < 0 || req->tv_nsec > 999999999 || req->tv_sec < 0) {
    errno = EINVAL;
    return -1;
  }
  uint64_t ns = (uint64_t)req->tv_sec * 1000000000u + (uint64_t)req->tv_nsec, t0 = 0, t = 0;
  if (__wasi_clock_time_get(1, 1000, &t0) == 0) {
    do
      if (__wasi_clock_time_get(1, 1000, &t)) break;
    while (t - t0 < ns);
  }
  if (rem) rem->tv_sec = 0, rem->tv_nsec = 0;
  return 0;
}

struct tm *gmtime_r(const time_t *t, struct tm *out) {
  struct tm *g = gmtime(t);
  if (!g) return 0;
  memcpy(out, g, sizeof *out);
  out->tm_gmtoff = 0;
  out->tm_zone = "GMT";
  return out;
}

struct tm *localtime_r(const time_t *t, struct tm *out) {
  if (!gmtime_r(t, out)) return 0;
  out->tm_zone = "UTC";
  return out;
}

int utimes(const char *path, const struct timeval times[2]) {
  (void)path;
  (void)times;
  errno = ENOSYS;
  return -1;
}

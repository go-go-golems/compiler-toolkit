/* time.c — the clocks of time.h on WASI's clock_time_get (realtime and process CPU time), and gmtime */
#include <time.h>
#include "__libc.h"

static uint64_t now(int clock) {
  uint64_t t = 0;
  if (__wasi_clock_time_get(clock, 1000, &t) != 0) return 0;
  return t;
}

time_t time(time_t *t) {
  time_t s = (time_t)(now(0) / 1000000000u);
  if (t) *t = s;
  return s;
}

clock_t clock(void) { return (clock_t)(now(2) / 1000u); }

double difftime(time_t a, time_t b) { return (double)(a - b); }

int timespec_get(struct timespec *ts, int base) {
  if (base != TIME_UTC) return 0;
  uint64_t t = now(0);
  ts->tv_sec = (time_t)(t / 1000000000u);
  ts->tv_nsec = (long)(t % 1000000000u);
  return base;
}

/* the civil date of a day count from 1970-01-01 (proleptic Gregorian), by eras of 400 years */
struct tm *gmtime(const time_t *t) {
  static struct tm tm;
  long long s = *t, days = s / 86400, rem = s % 86400;
  if (rem < 0) {
    rem += 86400;
    days--;
  }
  tm.tm_hour = (int)(rem / 3600);
  tm.tm_min = (int)(rem / 60 % 60);
  tm.tm_sec = (int)(rem % 60);
  tm.tm_wday = (int)((days % 7 + 11) % 7); /* 1970-01-01 was a Thursday */
  long long z = days + 719468;
  long long era = (z >= 0 ? z : z - 146096) / 146097;
  long long doe = z - era * 146097;
  long long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  long long y = yoe + era * 400;
  long long doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  long long mp = (5 * doy + 2) / 153;
  long long d = doy - (153 * mp + 2) / 5 + 1;
  long long m = mp < 10 ? mp + 3 : mp - 9;
  if (m <= 2) y++;
  tm.tm_year = (int)(y - 1900);
  tm.tm_mon = (int)(m - 1);
  tm.tm_mday = (int)d;
  int leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
  static const int before[12] = {0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334};
  tm.tm_yday = before[m - 1] + (int)d - 1 + (m > 2 && leap);
  tm.tm_isdst = 0;
  return &tm;
}

struct tm *localtime(const time_t *t) { return gmtime(t); }

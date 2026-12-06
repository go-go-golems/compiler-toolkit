/* time.h — ctk-c's C library (minimal: the clocks, no calendar beyond gmtime) */
#ifndef __CTK_TIME_H
#define __CTK_TIME_H
#include <stddef.h>
#ifndef __CTK_TIME_T
#define __CTK_TIME_T
typedef long long time_t;
#endif
typedef long long clock_t;
#define CLOCKS_PER_SEC 1000000LL
struct timespec { time_t tv_sec; long tv_nsec; };
struct tm { int tm_sec, tm_min, tm_hour, tm_mday, tm_mon, tm_year, tm_wday, tm_yday, tm_isdst; };
time_t time(time_t *t);
clock_t clock(void);
double difftime(time_t a, time_t b);
struct tm *gmtime(const time_t *t);
struct tm *localtime(const time_t *t);
#define TIME_UTC 1
int timespec_get(struct timespec *ts, int base);
/* strftime.c: the calendar in the "C" locale; local time is UTC */
time_t mktime(struct tm *tm);
size_t strftime(char *restrict s, size_t max, const char *restrict fmt, const struct tm *restrict tm);
char *asctime(const struct tm *tm);
char *ctime(const time_t *t);
#endif

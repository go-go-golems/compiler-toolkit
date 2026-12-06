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
struct tm { int tm_sec, tm_min, tm_hour, tm_mday, tm_mon, tm_year, tm_wday, tm_yday, tm_isdst; long tm_gmtoff; const char *tm_zone; };
time_t time(time_t *t);
clock_t clock(void);
double difftime(time_t a, time_t b);
struct tm *gmtime(const time_t *t);
struct tm *localtime(const time_t *t);
#define TIME_UTC 1
int timespec_get(struct timespec *ts, int base);
/* POSIX (libc/src/posixtime.c): WASI's clocks by id (realtime 0, monotonic 1, process 2, thread 3); local time is UTC */
typedef int clockid_t;
#define CLOCK_REALTIME 0
#define CLOCK_MONOTONIC 1
#define CLOCK_PROCESS_CPUTIME_ID 2
#define CLOCK_THREAD_CPUTIME_ID 3
int clock_gettime(clockid_t id, struct timespec *ts);
int clock_getres(clockid_t id, struct timespec *ts);
int nanosleep(const struct timespec *req, struct timespec *rem);
struct tm *gmtime_r(const time_t *t, struct tm *out);
struct tm *localtime_r(const time_t *t, struct tm *out);
/* strftime.c: the calendar in the "C" locale; local time is UTC */
time_t mktime(struct tm *tm);
size_t strftime(char *restrict s, size_t max, const char *restrict fmt, const struct tm *restrict tm);
char *asctime(const struct tm *tm);
char *ctime(const time_t *t);
#endif

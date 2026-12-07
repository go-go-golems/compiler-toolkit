/* time.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_TIME_H
#define CTK_SYS_TIME_H
#include <sys/types.h>
struct tm {
  int tm_sec, tm_min, tm_hour, tm_mday, tm_mon, tm_year, tm_wday, tm_yday, tm_isdst;
  long tm_gmtoff;
  const char *tm_zone;
};
time_t time(time_t *t);
struct tm *localtime(const time_t *t);
struct tm *gmtime(const time_t *t);
char *ctime_r(const time_t *t, char *buf);
size_t strftime(char *buf, size_t n, const char *fmt, const struct tm *tm);
#endif

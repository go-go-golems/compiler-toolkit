/* timefmt.c — strftime, mktime, asctime and ctime (strftime.c), setlocale and localeconv (locale.c), signal and raise
 * (signal.c). ctk-c's local time is UTC, so NAME.expected comes from glibc with TZ=UTC
 * (TZ=UTC node … CTK-008/scripts/10-libc-expected.ts apps/c/test/libc/timefmt.c). %Z is left out: glibc's gmtime
 * names the zone "GMT", ours "UTC". The handler test also checks that SIG_IGN is no function's pointer: the first
 * function in the table has index 1, and SIG_IGN was 1 at first. */
#include <limits.h>
#include <locale.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

static void show(time_t t) {
  char b[256];
  struct tm *tm = gmtime(&t);
  size_t n = strftime(b, sizeof b, "%Y-%m-%d %H:%M:%S|%a %A %b %B %h|%j %U %W %u %w|%G %g %V|%y %C %e|%D %F %T %R|%r %p %I|%z %%", tm);
  printf("%lld: %zu [%s]\n", (long long)t, n, b);
  n = strftime(b, sizeof b, "[%c] [%x] [%X]%n%t.", tm);
  printf("  %zu %s\n", n, b);
  printf("  asctime %s", asctime(tm));
}

static void norm(int y, int mo, int d, int h, int mi, int s) {
  struct tm tm;
  memset(&tm, 0, sizeof tm);
  tm.tm_year = y - 1900, tm.tm_mon = mo, tm.tm_mday = d, tm.tm_hour = h, tm.tm_min = mi, tm.tm_sec = s, tm.tm_isdst = 0;
  time_t t = mktime(&tm);
  printf("mktime(%d,%d,%d,%d,%d,%d) = %lld -> %04d-%02d-%02d %02d:%02d:%02d wday %d yday %d\n", y, mo, d, h, mi, s, (long long)t,
         tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec, tm.tm_wday, tm.tm_yday);
}

static volatile sig_atomic_t got;
static void on(int sig) { got = sig; }

int main(void) {
  static const time_t times[] = {0, -1, 951782400, 1000000000, 1700000000, 1609632000, 1735516800, 1230508800,
                                 4102444800LL, -2208988800LL, 253402300799LL};
  for (unsigned i = 0; i < sizeof times / sizeof times[0]; i++) show(times[i]);
  /* year 1 without %C: C11 says 00–99 (ctk-c and musl print "00"), glibc prints "0" */
  char y1[64];
  time_t t1 = -62135596800LL;
  printf("year 1: %zu [%s]\n", strftime(y1, sizeof y1, "%Y %y %G %g %V %j %a %F %D", gmtime(&t1)), y1);

  /* a buffer too small: 0; exactly large enough (with the NUL): the length */
  char b[16];
  struct tm *tm = gmtime(&times[4]);
  size_t small = strftime(b, 10, "%Y-%m-%d", tm);
  size_t exact = strftime(b, 11, "%Y-%m-%d", tm);
  printf("small %zu exact %zu [%s]", small, exact, b);
  printf(" empty %zu\n", strftime(b, sizeof b, "", tm));
  printf("%s\n", b[0] ? "nonempty" : "empty");
  time_t t = 1234567890;
  printf("ctime %s", ctime(&t));

  norm(2024, 1, 29, 12, 0, 0);    /* 2024-02-29 */
  norm(2023, 1, 29, 12, 0, 0);    /* 2023-03-01 */
  norm(2023, 12, 1, 0, 0, 0);     /* month 12: 2024-01 */
  norm(2023, 0, 0, 0, 0, 0);      /* day 0: 2022-12-31 */
  norm(2000, 0, 1, 0, 0, -1);     /* 1999-12-31 23:59:59 */
  norm(1970, 0, 1, 0, 0, 0);
  norm(1969, 11, 31, 23, 59, 59);
  norm(1900, 0, 1, 0, 0, 0);
  norm(2038, 0, 19, 3, 14, 8);
  norm(2020, -14, 400, 25, 61, 3600);

  printf("setlocale(LC_ALL, NULL) = %s\n", setlocale(LC_ALL, NULL));
  printf("setlocale(LC_ALL, \"C\") = %s\n", setlocale(LC_ALL, "C"));
  printf("setlocale(LC_NUMERIC, \"POSIX\") = %s\n", setlocale(LC_NUMERIC, "POSIX"));
  printf("setlocale(LC_ALL, \"xx_NOPE.UTF-8\") = %s\n", setlocale(LC_ALL, "xx_NOPE.UTF-8") ? "non-null" : "null");
  struct lconv *lc = localeconv();
  printf("lconv [%s] [%s] [%s] [%s] %d %d %d\n", lc->decimal_point, lc->thousands_sep, lc->grouping, lc->int_curr_symbol,
         lc->frac_digits == CHAR_MAX, lc->p_cs_precedes == CHAR_MAX, lc->int_n_sign_posn == CHAR_MAX);

  /* one call per statement: the order of a call's arguments is unspecified */
  int r = signal(SIGUSR1, on) == SIG_DFL;
  printf("signal %d\n", r);
  r = raise(SIGUSR1);
  printf("raise %d got %d\n", r, (int)got);
  r = signal(SIGINT, SIG_IGN) == SIG_DFL;
  printf("ignore %d", r);
  r = raise(SIGINT);
  printf(" raise %d\n", r);
  r = signal(SIGINT, SIG_DFL) == SIG_IGN;
  printf("previous %d\n", r);
  r = raise(SIGCHLD);
  printf("SIGCHLD default: raise %d\n", r);
  return 0;
}

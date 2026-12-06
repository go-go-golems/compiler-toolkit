/* strftime.c — the calendar functions of time.h beyond the clocks: mktime, strftime, asctime and ctime, in the "C"
   locale. Local time is UTC here (there is no time zone database in a WASI command), so mktime is timegm and %z is
   +0000. (CTK-011: Lua's os.time and os.date.) */
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

static long long floordiv(long long a, long long b) { return a / b - (a % b != 0 && (a < 0) != (b < 0)); }
static long long floormod(long long a, long long b) { return a - floordiv(a, b) * b; }

/* days from 1970-01-01 to y-m-d (m 1..12), proleptic Gregorian */
static long long daysFromCivil(long long y, long long m, long long d) {
  y -= m <= 2;
  long long era = floordiv(y, 400);
  long long yoe = y - era * 400;
  long long doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  long long doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + doe - 719468;
}

static int isLeap(long long y) { return (y % 4 == 0 && y % 100 != 0) || y % 400 == 0; }

/* the struct tm fields that follow from a time, or -1 when the year does not fit in an int */
static int civil(long long t, struct tm *tm) {
  long long days = floordiv(t, 86400), rem = floormod(t, 86400);
  long long z = days + 719468;
  long long era = floordiv(z, 146097);
  long long doe = z - era * 146097;
  long long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  long long doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  long long mp = (5 * doy + 2) / 153;
  long long d = doy - (153 * mp + 2) / 5 + 1;
  long long m = mp < 10 ? mp + 3 : mp - 9;
  long long y = yoe + era * 400 + (m <= 2);
  if (y - 1900 > INT_MAX || y - 1900 < INT_MIN) return -1;
  static const int before[12] = {0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334};
  tm->tm_year = (int)(y - 1900);
  tm->tm_mon = (int)(m - 1);
  tm->tm_mday = (int)d;
  tm->tm_hour = (int)(rem / 3600);
  tm->tm_min = (int)(rem / 60 % 60);
  tm->tm_sec = (int)(rem % 60);
  tm->tm_wday = (int)floormod(days + 4, 7); /* 1970-01-01 was a Thursday */
  tm->tm_yday = before[m - 1] + (int)d - 1 + (m > 2 && isLeap(y));
  tm->tm_isdst = 0;
  return 0;
}

/* normalizes the fields (any values: 70 seconds, month 13, day 0 …) and returns the time; -1 (errno EOVERFLOW) when
   the normalized year does not fit in tm_year */
time_t mktime(struct tm *tm) {
  long long mon = tm->tm_mon;
  long long y = (long long)tm->tm_year + 1900 + floordiv(mon, 12);
  mon = floormod(mon, 12);
  long long t = (daysFromCivil(y, mon + 1, 1) + (long long)tm->tm_mday - 1) * 86400 + (long long)tm->tm_hour * 3600 +
                (long long)tm->tm_min * 60 + tm->tm_sec;
  struct tm out;
  if (civil(t, &out) != 0) {
    errno = EOVERFLOW;
    return (time_t)-1;
  }
  *tm = out;
  return (time_t)t;
}

static const char *const wdays[7] = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
static const char *const months[12] = {"January", "February", "March", "April", "May", "June",
                                       "July", "August", "September", "October", "November", "December"};

/* ISO 8601: weeks start on Monday; week 1 holds the year's first Thursday */
static int isoWeeksIn(long long y) {
  long long p = floormod(y + floordiv(y, 4) - floordiv(y, 100) + floordiv(y, 400), 7);
  long long q = floormod(y - 1 + floordiv(y - 1, 4) - floordiv(y - 1, 100) + floordiv(y - 1, 400), 7);
  return 52 + (p == 4 || q == 3);
}
static int isoWeek(const struct tm *tm, long long *isoYear) {
  long long y = (long long)tm->tm_year + 1900;
  int wdayMon = (tm->tm_wday + 6) % 7;
  int w = (tm->tm_yday - wdayMon + 10) / 7;
  if (w < 1) {
    y--;
    w = isoWeeksIn(y);
  } else if (w > isoWeeksIn(y)) {
    y++;
    w = 1;
  }
  *isoYear = y;
  return w;
}

typedef struct {
  char *s;
  size_t n, max;
  int full;
} Out;

static void emit(Out *o, const char *s, size_t k) {
  if (o->n + k >= o->max) {
    o->full = 1;
    return;
  }
  memcpy(o->s + o->n, s, k);
  o->n += k;
}
static void emits(Out *o, const char *s) { emit(o, s, strlen(s)); }
static void emitf(Out *o, const char *fmt, long long v) {
  char b[32];
  int k = snprintf(b, sizeof b, fmt, v);
  emit(o, b, (size_t)k);
}

static void conv(Out *o, char c, const struct tm *tm);

static void sub(Out *o, const char *fmt, const struct tm *tm) {
  for (; *fmt; fmt++) {
    if (*fmt != '%') emit(o, fmt, 1);
    else conv(o, *++fmt, tm);
  }
}

static void conv(Out *o, char c, const struct tm *tm) {
  long long year = (long long)tm->tm_year + 1900, iy;
  int hour12 = tm->tm_hour % 12 ? tm->tm_hour % 12 : 12;
  switch (c) {
  case 'a': emit(o, wdays[floormod(tm->tm_wday, 7)], 3); break;
  case 'A': emits(o, wdays[floormod(tm->tm_wday, 7)]); break;
  case 'b':
  case 'h': emit(o, months[floormod(tm->tm_mon, 12)], 3); break;
  case 'B': emits(o, months[floormod(tm->tm_mon, 12)]); break;
  case 'c': sub(o, "%a %b %e %H:%M:%S %Y", tm); break;
  case 'C': emitf(o, "%02lld", floordiv(year, 100)); break;
  case 'd': emitf(o, "%02lld", tm->tm_mday); break;
  case 'D': sub(o, "%m/%d/%y", tm); break;
  case 'e': emitf(o, "%2lld", tm->tm_mday); break;
  case 'F': sub(o, "%Y-%m-%d", tm); break;
  case 'g': isoWeek(tm, &iy); emitf(o, "%02lld", floormod(iy, 100)); break;
  case 'G': isoWeek(tm, &iy); emitf(o, "%lld", iy); break;
  case 'H': emitf(o, "%02lld", tm->tm_hour); break;
  case 'I': emitf(o, "%02lld", hour12); break;
  case 'j': emitf(o, "%03lld", tm->tm_yday + 1); break;
  case 'm': emitf(o, "%02lld", tm->tm_mon + 1); break;
  case 'M': emitf(o, "%02lld", tm->tm_min); break;
  case 'n': emit(o, "\n", 1); break;
  case 'p': emits(o, tm->tm_hour < 12 ? "AM" : "PM"); break;
  case 'r': sub(o, "%I:%M:%S %p", tm); break;
  case 'R': sub(o, "%H:%M", tm); break;
  case 'S': emitf(o, "%02lld", tm->tm_sec); break;
  case 't': emit(o, "\t", 1); break;
  case 'T': sub(o, "%H:%M:%S", tm); break;
  case 'u': emitf(o, "%lld", tm->tm_wday == 0 ? 7 : tm->tm_wday); break;
  case 'U': emitf(o, "%02lld", (tm->tm_yday + 7 - tm->tm_wday) / 7); break;
  case 'V': emitf(o, "%02lld", isoWeek(tm, &iy)); break;
  case 'w': emitf(o, "%lld", tm->tm_wday); break;
  case 'W': emitf(o, "%02lld", (tm->tm_yday + 7 - (tm->tm_wday + 6) % 7) / 7); break;
  case 'x': sub(o, "%m/%d/%y", tm); break;
  case 'X': sub(o, "%H:%M:%S", tm); break;
  case 'y': emitf(o, "%02lld", floormod(year, 100)); break;
  case 'Y': emitf(o, "%lld", year); break;
  case 'z': emits(o, "+0000"); break;
  case 'Z': emits(o, "UTC"); break;
  case '%': emit(o, "%", 1); break;
  case 0: break; /* a lone % at the end */
  default: { /* not a conversion: written as it is */
    char b[2] = {'%', c};
    emit(o, b, 2);
  }
  }
}

size_t strftime(char *restrict s, size_t max, const char *restrict fmt, const struct tm *restrict tm) {
  Out o = {s, 0, max, 0};
  for (; *fmt && !o.full; fmt++) {
    if (*fmt != '%') {
      emit(&o, fmt, 1);
      continue;
    }
    char c = *++fmt;
    if (c == 'E' || c == 'O') c = *++fmt; /* the alternative representations are the C locale's own */
    conv(&o, c, tm);
    if (!c) break;
  }
  if (o.full || max == 0) return 0;
  s[o.n] = 0;
  return o.n;
}

char *asctime(const struct tm *tm) {
  static char b[64];
  snprintf(b, sizeof b, "%.3s %.3s%3d %.2d:%.2d:%.2d %d\n", wdays[floormod(tm->tm_wday, 7)],
           months[floormod(tm->tm_mon, 12)], tm->tm_mday, tm->tm_hour, tm->tm_min, tm->tm_sec, tm->tm_year + 1900);
  return b;
}

char *ctime(const time_t *t) { return asctime(localtime(t)); }

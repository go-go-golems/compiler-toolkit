/* locale.c — the "C" locale (see locale.h) */
#include <limits.h>
#include <locale.h>
#include <string.h>

char *setlocale(int category, const char *locale) {
  static char c[] = "C";
  if (category < LC_CTYPE || category > LC_ALL) return 0;
  if (!locale || !*locale || !strcmp(locale, "C") || !strcmp(locale, "POSIX")) return c;
  return 0;
}

struct lconv *localeconv(void) {
  static struct lconv c = {
    ".", "", "", "", "", "", "", "", "", "",
    CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX,
    CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX, CHAR_MAX,
  };
  return &c;
}

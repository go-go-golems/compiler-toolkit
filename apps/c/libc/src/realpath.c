/* realpath.c — the absolute form of a path (CTK-011, for QuickJS's module loader and os.realpath). The current
   directory is "/" and the hosts refuse symbolic links, so the path is resolved by its names alone: "." is dropped,
   ".." removes the name before it (and stays at "/"). As POSIX requires, the path must exist (stat), and so must every
   directory that a ".." leaves: "a/../b" fails when "a" does not exist. */
#include <errno.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

char *realpath(const char *restrict path, char *restrict resolved) {
  if (!path) {
    errno = EINVAL;
    return 0;
  }
  if (!*path) {
    errno = ENOENT;
    return 0;
  }
  char out[PATH_MAX];
  size_t n = 0;
  out[n++] = '/';
  const char *p = path;
  for (;;) {
    while (*p == '/') p++;
    if (!*p) break;
    const char *q = p;
    while (*q && *q != '/') q++;
    size_t len = (size_t)(q - p);
    if (len == 1 && p[0] == '.') {
      /* nothing */
    } else if (len == 2 && p[0] == '.' && p[1] == '.') {
      struct stat st;
      out[n > 1 ? n - 1 : n] = 0; /* without the '/' after the last name */
      int r = stat(out, &st);
      if (n > 1) out[n - 1] = '/';
      if (r != 0) return 0;
      if (!S_ISDIR(st.st_mode)) {
        errno = ENOTDIR;
        return 0;
      }
      if (n > 1) {
        n--; /* the '/' after the last name */
        while (n > 1 && out[n - 1] != '/') n--;
      }
    } else {
      if (n + len + 1 >= PATH_MAX) {
        errno = ENAMETOOLONG;
        return 0;
      }
      memcpy(out + n, p, len);
      n += len;
      out[n++] = '/';
    }
    p = q;
  }
  if (n > 1) n--; /* no trailing '/' but on the root */
  out[n] = 0;
  struct stat st;
  if (stat(out, &st) != 0) return 0;
  if (!resolved) {
    resolved = malloc(n + 1);
    if (!resolved) {
      errno = ENOMEM;
      return 0;
    }
  }
  memcpy(resolved, out, n + 1);
  return resolved;
}

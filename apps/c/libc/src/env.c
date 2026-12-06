/* env.c — the environment (CTK-011): read from WASI's environ_get at the first use, then changed by setenv and
   unsetenv. `environ` is a macro over __ctk_environ() (unistd.h), so that the list exists before a program reads it;
   getenv (stdlib.c) reads the same list. Strings that setenv replaces are not freed (a program may still hold them). */
#include <errno.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "__libc.h"

static char **env;
static size_t count;
static char *none[1];

char ***__ctk_environ(void) {
  if (!env) {
    size_t n = 0, size = 0;
    char **list = 0;
    char *buf = 0;
    if (__wasi_environ_sizes_get(&n, &size) == 0 && n) {
      list = malloc((n + 1) * sizeof(char *));
      buf = malloc(size ? size : 1);
      if (!list || !buf || __wasi_environ_get(list, buf) != 0) {
        free(list);
        free(buf);
        list = 0;
      }
    }
    if (list) {
      list[n] = 0;
      env = list;
      count = n;
    } else {
      env = none;
      count = 0;
    }
  }
  return &env;
}

/* the index of NAME in the list, or count */
static size_t find(const char *name, size_t len) {
  size_t i = 0;
  for (; i < count; i++)
    if (!strncmp(env[i], name, len) && env[i][len] == '=') break;
  return i;
}

static int bad_name(const char *name) {
  if (!name || !*name || strchr(name, '=')) {
    errno = EINVAL;
    return 1;
  }
  return 0;
}

int setenv(const char *name, const char *value, int overwrite) {
  if (bad_name(name)) return -1;
  __ctk_environ();
  size_t len = strlen(name), vlen = strlen(value), i = find(name, len);
  if (i < count && !overwrite) return 0;
  char *s = malloc(len + vlen + 2);
  if (!s) {
    errno = ENOMEM;
    return -1;
  }
  memcpy(s, name, len);
  s[len] = '=';
  memcpy(s + len + 1, value, vlen + 1);
  if (i < count) {
    env[i] = s;
    return 0;
  }
  /* a new list: the first may be WASI's or the static empty one */
  char **list = malloc((count + 2) * sizeof(char *));
  if (!list) {
    free(s);
    errno = ENOMEM;
    return -1;
  }
  memcpy(list, env, count * sizeof(char *));
  list[count++] = s;
  list[count] = 0;
  env = list;
  return 0;
}

int unsetenv(const char *name) {
  if (bad_name(name)) return -1;
  __ctk_environ();
  size_t len = strlen(name), j = 0;
  for (size_t i = 0; i < count; i++)
    if (strncmp(env[i], name, len) || env[i][len] != '=') env[j++] = env[i];
  count = j;
  env[count] = 0;
  return 0;
}

/* wasi/missing.c — what wasi-libc declares and leaves undefined that the real-world projects' WASI ports call, as
   ctk-c and the clang reference build compile them: mkstemp and tmpfile (Lua's os.tmpname and io.tmpfile, QuickJS's
   std.tmpfile) and system (Lua's os.execute; Doom's i_system.c, which asks whether zenity is there). wasi-libc is
   ctk-c's C library since CTK-018, and the reference's; WASI has no temporary directory and no shell. A run's
   directory is its "/", so a temporary file is a new file there: mkstemp replaces the template's XXXXXX with a
   number and creates the file with O_EXCL (the next number when one exists); tmpfile is such a file, opened "w+" and
   unlinked at once, as POSIX's is. system says there is no command processor (C11 7.22.4.8: system(NULL) is 0), and
   fails with ENOSYS when given a command. Until CTK-018 ctk-c's own library had tmpfile and system. Listed in each
   manifest that uses it. */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int mkstemp(char *template) {
  static unsigned next;
  size_t n = strlen(template);
  if (n < 6 || strcmp(template + n - 6, "XXXXXX") != 0) {
    errno = EINVAL;
    return -1;
  }
  for (unsigned tries = 0; tries < 1000000; tries++) {
    char digits[7];
    snprintf(digits, sizeof digits, "%06u", next++ % 1000000);
    memcpy(template + n - 6, digits, 6);
    int fd = open(template, O_RDWR | O_CREAT | O_EXCL, 0600);
    if (fd >= 0 || errno != EEXIST) return fd;
  }
  errno = EEXIST;
  return -1;
}

FILE *tmpfile(void) {
  char name[] = "/tmpfile-XXXXXX";
  int fd = mkstemp(name);
  if (fd < 0) return NULL;
  unlink(name);
  FILE *f = fdopen(fd, "w+");
  if (!f) close(fd);
  return f;
}

int system(const char *command) {
  if (!command) return 0;
  errno = ENOSYS;
  return -1;
}

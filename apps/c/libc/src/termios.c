/* termios.c — no terminal or device control under WASI (CTK-011, for QuickJS's os.ttySetRaw and os.ttyGetWinSize):
   a descriptor that exists is not a terminal (ENOTTY), one that does not is EBADF. */
#include <errno.h>
#include <sys/ioctl.h>
#include <termios.h>
#include "__libc.h"

static int notty(int fd) {
  __wasi_fdstat st;
  errno = __wasi_fd_fdstat_get(fd, &st) != 0 ? EBADF : ENOTTY;
  return -1;
}
int tcgetattr(int fd, struct termios *t) {
  (void)t;
  return notty(fd);
}
int tcsetattr(int fd, int when, const struct termios *t) {
  (void)when, (void)t;
  return notty(fd);
}
int ioctl(int fd, unsigned long request, ...) {
  (void)request;
  return notty(fd);
}

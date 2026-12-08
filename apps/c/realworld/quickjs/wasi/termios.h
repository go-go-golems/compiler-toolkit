/* termios.h — for QuickJS's os module on WASI (ours:quickjs-libc-wasi.c says why): wasi-libc has no terminals. The
   types and flags are Linux's values; tcgetattr and tcsetattr fail with ENOTTY, as on a descriptor that is not a
   terminal. struct winsize and TIOCGWINSZ are here too (Linux has them through <sys/ioctl.h>): wasi-libc's ioctl
   refuses the request with EINVAL, so os.ttyGetWinSize gives null, as for a descriptor that is not a terminal. */
#ifndef CTK_QJS_TERMIOS_H
#define CTK_QJS_TERMIOS_H
#include <errno.h>

typedef unsigned char cc_t;
typedef unsigned int speed_t;
typedef unsigned int tcflag_t;
#define NCCS 32
struct termios {
  tcflag_t c_iflag, c_oflag, c_cflag, c_lflag;
  cc_t c_line;
  cc_t c_cc[NCCS];
  speed_t c_ispeed, c_ospeed;
};
#define VTIME 5
#define VMIN 6
#define IGNBRK 0000001
#define BRKINT 0000002
#define PARMRK 0000010
#define ISTRIP 0000040
#define INLCR 0000100
#define IGNCR 0000200
#define ICRNL 0000400
#define IXON 0002000
#define OPOST 0000001
#define CSIZE 0000060
#define CS8 0000060
#define PARENB 0000400
#define ECHO 0000010
#define ECHONL 0000100
#define ICANON 0000002
#define IEXTEN 0100000
#define TCSANOW 0

static inline int tcgetattr(int fd, struct termios *t) {
  (void)fd, (void)t;
  errno = ENOTTY;
  return -1;
}
static inline int tcsetattr(int fd, int act, const struct termios *t) {
  (void)fd, (void)act, (void)t;
  errno = ENOTTY;
  return -1;
}

struct winsize {
  unsigned short ws_row, ws_col, ws_xpixel, ws_ypixel;
};
#define TIOCGWINSZ 0x5413
#endif

/* sys/ioctl.h — ctk-c's C library: no device control under WASI; ioctl fails with ENOTTY (libc/src/termios.c) */
#ifndef __CTK_SYS_IOCTL_H
#define __CTK_SYS_IOCTL_H
struct winsize {
  unsigned short ws_row, ws_col, ws_xpixel, ws_ypixel;
};
#define TIOCGWINSZ 0x5413
#define TIOCSWINSZ 0x5414
#define FIONREAD 0x541B
int ioctl(int fd, unsigned long request, ...);
#endif

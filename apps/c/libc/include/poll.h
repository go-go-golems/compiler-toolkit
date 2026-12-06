/* poll.h — ctk-c's C library: poll without poll_oneoff (the hosts here have none): every open descriptor is ready for
   what is asked, and with nothing ready poll waits out the timeout by watching the clock (libc/src/poll.c) */
#ifndef __CTK_POLL_H
#define __CTK_POLL_H
struct pollfd {
  int fd;
  short events;
  short revents;
};
typedef unsigned long nfds_t;
#define POLLIN 0x001
#define POLLPRI 0x002
#define POLLOUT 0x004
#define POLLERR 0x008
#define POLLHUP 0x010
#define POLLNVAL 0x020
#define POLLRDNORM 0x040
#define POLLRDBAND 0x080
#define POLLWRNORM 0x100
#define POLLWRBAND 0x200
int poll(struct pollfd *fds, nfds_t n, int timeout);
#endif

/* poll.c — poll on WASI without poll_oneoff (CTK-011, for QuickJS's event loop, whose timers wait in poll): a
   descriptor that exists is ready for reading and writing (a read may then block, as a read of a terminal does), one
   that does not gets POLLNVAL; a negative fd is skipped. With nothing ready, poll waits for the timeout on the
   monotonic clock and returns 0; it cannot wait forever with nothing to wait for (EINVAL). */
#include <errno.h>
#include <poll.h>
#include "__libc.h"

int poll(struct pollfd *fds, nfds_t n, int timeout) {
  int ready = 0;
  for (nfds_t i = 0; i < n; i++) {
    fds[i].revents = 0;
    if (fds[i].fd < 0) continue;
    __wasi_fdstat st;
    if (__wasi_fd_fdstat_get(fds[i].fd, &st) != 0) fds[i].revents = POLLNVAL;
    else fds[i].revents = fds[i].events & (POLLIN | POLLOUT | POLLRDNORM | POLLWRNORM);
    if (fds[i].revents) ready++;
  }
  if (ready || timeout == 0) return ready;
  if (timeout < 0) {
    errno = EINVAL;
    return -1;
  }
  uint64_t t0 = 0, t = 0, ns = (uint64_t)timeout * 1000000u;
  if (__wasi_clock_time_get(1, 1000, &t0) == 0) {
    do
      if (__wasi_clock_time_get(1, 1000, &t)) break;
    while (t - t0 < ns);
  }
  return 0;
}

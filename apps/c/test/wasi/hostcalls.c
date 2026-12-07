/* hostcalls.c — the WASI calls the hosts gained for wasi-libc (CTK-018): clock_res_get, poll_oneoff (nanosleep,
   poll), fd_allocate, fd_advise, the two set_times, fd_renumber, path_link, path_readlink, path_symlink (refused),
   sock_send (no descriptor is a socket). Run in a directory of its own. */
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include <wasi/libc.h>
int main(void) {
  struct timespec r, a, b, d = {0, 20 * 1000000};
  printf("getres %d %d\n", clock_getres(CLOCK_MONOTONIC, &r), r.tv_sec == 0 && r.tv_nsec > 0);
  clock_gettime(CLOCK_MONOTONIC, &a);
  printf("nanosleep %d\n", nanosleep(&d, 0));
  clock_gettime(CLOCK_MONOTONIC, &b);
  long ms = (b.tv_sec - a.tv_sec) * 1000 + (b.tv_nsec - a.tv_nsec) / 1000000;
  printf("slept >= 20 ms %d\n", ms >= 20);
  int fd = open("f.txt", O_CREAT | O_RDWR, 0644);
  write(fd, "abc", 3);
  printf("fallocate %d\n", posix_fallocate(fd, 0, 100));
  struct stat st;
  fstat(fd, &st);
  printf("size %lld\n", (long long)st.st_size);
  printf("fadvise %d\n", posix_fadvise(fd, 0, 0, POSIX_FADV_SEQUENTIAL));
  struct timespec ts[2] = {{1000000000, 0}, {1000000000, 0}};
  printf("futimens %d\n", futimens(fd, ts));
  printf("utimensat %d\n", utimensat(AT_FDCWD, "f.txt", ts, 0));
  int g = open("g.txt", O_CREAT | O_RDWR, 0644);
  printf("renumber %d\n", __wasilibc_fd_renumber(fd, g));
  printf("g size %lld\n", (long long)lseek(g, 0, SEEK_END));
  printf("link %d\n", link("f.txt", "h.txt"));
  stat("h.txt", &st);
  printf("h size %lld\n", (long long)st.st_size);
  char buf[64];
  errno = 0;
  printf("readlink %d %d\n", (int)readlink("f.txt", buf, sizeof buf), errno == EINVAL);
  errno = 0;
  printf("symlink %d %d\n", symlink("f.txt", "s.txt"), errno == ENOTSUP || errno == EPERM);
  struct pollfd p = {g, POLLIN, 0}; /* fd was renumbered to g */
  printf("poll %d\n", poll(&p, 1, 0));
  errno = 0;
  printf("send %d %d\n", (int)send(g, "x", 1, 0), errno == ENOTSOCK);
  return 0;
}

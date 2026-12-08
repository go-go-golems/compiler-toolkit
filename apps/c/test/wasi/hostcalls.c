/* hostcalls.c — the WASI calls the hosts gained for wasi-libc (CTK-018): clock_res_get, poll_oneoff (nanosleep,
   poll), fd_allocate (not supported, as wasmtime), fd_advise, the two set_times, fd_renumber, path_link, path_readlink,
   path_symlink (the native host makes links, the in-memory one none), sock_send (no descriptor is a socket); and the
   rights and flags fcntl reads. Run in a directory of its own. */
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
  printf("fallocate ENOTSUP %d\n", posix_fallocate(fd, 0, 100) == ENOTSUP);
  printf("getfl %d\n", fcntl(fd, F_GETFL) == O_RDWR);
  printf("setfl %d %d\n", fcntl(fd, F_SETFL, O_NONBLOCK), fcntl(fd, F_GETFL) == (O_RDWR | O_NONBLOCK));
  printf("stdio getfl %d %d, setfl %d\n", fcntl(0, F_GETFL) == O_RDONLY, fcntl(1, F_GETFL) == O_WRONLY, fcntl(1, F_SETFL, O_APPEND));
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
  int sl = symlink("f.txt", "s.txt");
  printf("symlink made or refused %d\n", sl == 0 || errno == ENOTSUP);
  errno = 0;
  printf("absolute symlink refused %d\n", symlink("/etc/passwd", "abs") == -1);
  char bad[] = "x\xff.txt";
  errno = 0;
  printf("not UTF-8 %d %d\n", open(bad, O_CREAT | O_WRONLY, 0644), errno == EILSEQ);
  int dir = open(".", O_RDONLY | O_DIRECTORY);
  printf("faccessat W_OK through a read-only directory %d, R_OK %d\n", faccessat(dir, "f.txt", W_OK, 0), faccessat(dir, "f.txt", R_OK, 0));
  printf("fadvise on a directory EBADF %d\n", posix_fadvise(dir, 0, 0, POSIX_FADV_NORMAL) == EBADF);
  struct pollfd p = {g, POLLIN, 0}; /* fd was renumbered to g */
  printf("poll %d\n", poll(&p, 1, 0));
  errno = 0;
  printf("send %d %d\n", (int)send(g, "x", 1, 0), errno == ENOTSOCK);
  return 0;
}

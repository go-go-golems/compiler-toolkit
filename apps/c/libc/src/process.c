/* process.c — the POSIX calls a WASI command cannot make (CTK-011, for QuickJS's os module): no processes, no pipes,
   no descriptor duplication, no users, no links. Each fails with ENOSYS (waitpid with ECHILD: there is no child), so
   a program sees an ordinary error. readlink fails with EINVAL on a path that exists: the hosts refuse symbolic links,
   so no path is one. */
#include <errno.h>
#include <stdio.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static int nosys(void) {
  errno = ENOSYS;
  return -1;
}

pid_t fork(void) { return nosys(); }
int execv(const char *path, char *const argv[]) {
  (void)path, (void)argv;
  return nosys();
}
int execve(const char *path, char *const argv[], char *const envp[]) {
  (void)path, (void)argv, (void)envp;
  return nosys();
}
int execvp(const char *file, char *const argv[]) {
  (void)file, (void)argv;
  return nosys();
}
int pipe(int fds[2]) {
  (void)fds;
  return nosys();
}
int dup(int fd) {
  (void)fd;
  return nosys();
}
int dup2(int fd, int fd2) {
  (void)fd, (void)fd2;
  return nosys();
}
int setuid(uid_t uid) {
  (void)uid;
  return nosys();
}
int setgid(gid_t gid) {
  (void)gid;
  return nosys();
}
int symlink(const char *target, const char *path) {
  (void)target, (void)path;
  return nosys();
}
int link(const char *target, const char *path) {
  (void)target, (void)path;
  return nosys();
}

ssize_t readlink(const char *restrict path, char *restrict buf, size_t size) {
  (void)buf, (void)size;
  struct stat st;
  if (lstat(path, &st) != 0) return -1;
  errno = EINVAL;
  return -1;
}

pid_t waitpid(pid_t pid, int *status, int options) {
  (void)pid, (void)status, (void)options;
  errno = ECHILD;
  return -1;
}
pid_t wait(int *status) { return waitpid(-1, status, 0); }

FILE *popen(const char *cmd, const char *mode) {
  (void)cmd, (void)mode;
  errno = ENOSYS;
  return 0;
}
int pclose(FILE *f) {
  (void)f;
  return nosys();
}

/* sys/wait.h — for QuickJS's os module on WASI (ours:quickjs-libc-wasi.c says why): a WASI process has no children,
   so waitpid fails with ECHILD; the status macros are Linux's. */
#ifndef CTK_QJS_SYS_WAIT_H
#define CTK_QJS_SYS_WAIT_H
#include <errno.h>
#include <sys/types.h>

#define WNOHANG 1
#define WEXITSTATUS(s) (((s) & 0xff00) >> 8)
#define WTERMSIG(s) ((s) & 0x7f)
#define WIFEXITED(s) (!WTERMSIG(s))
#define WIFSIGNALED(s) (((s) & 0xffff) - 1U < 0xffu)

static inline pid_t waitpid(pid_t pid, int *status, int options) {
  (void)pid, (void)status, (void)options;
  errno = ECHILD;
  return -1;
}
#endif

/* signal.c — signal() and raise() for a WASI command (see signal.h): handlers are only ever run by raise(). */
#include <errno.h>
#include <signal.h>
#include <stdlib.h>

static __sighandler_t handlers[_NSIG];

__sighandler_t signal(int sig, __sighandler_t handler) {
  if (sig <= 0 || sig >= _NSIG || sig == SIGKILL || sig == SIGSTOP) {
    errno = EINVAL;
    return SIG_ERR;
  }
  __sighandler_t old = handlers[sig];
  handlers[sig] = handler;
  return old;
}

int raise(int sig) {
  if (sig <= 0 || sig >= _NSIG) {
    errno = EINVAL;
    return -1;
  }
  __sighandler_t h = handlers[sig];
  if (h == SIG_IGN) return 0;
  if (h == SIG_DFL) {
    if (sig == SIGCHLD || sig == SIGURG || sig == SIGWINCH || sig == SIGCONT) return 0;
    if (sig == SIGABRT) abort();
    _Exit(128 + sig);
  }
  handlers[sig] = SIG_DFL; /* as on System V and in C11's permission: the handler is reset before it runs */
  h(sig);
  return 0;
}

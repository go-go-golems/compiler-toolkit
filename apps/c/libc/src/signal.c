/* signal.c — signals within one WASI command (CTK-011, for QuickJS's os.signal and os.kill): handlers are kept in a
   table; raise, and kill of the program's own pid, call them. A default action ends the program with 128 + the
   signal's number, or does nothing for the signals POSIX ignores by default. The mask is kept and not used. */
#include <errno.h>
#include <signal.h>
#include <stdlib.h>
#include <unistd.h>

static sighandler_t handlers[NSIG];
static sigset_t mask;

static int bad(int sig) { return sig <= 0 || sig >= NSIG; }

sighandler_t signal(int sig, sighandler_t handler) {
  if (bad(sig) || sig == SIGKILL || sig == SIGSTOP) {
    errno = EINVAL;
    return SIG_ERR;
  }
  sighandler_t old = handlers[sig];
  handlers[sig] = handler;
  return old;
}

int raise(int sig) {
  if (bad(sig)) {
    errno = EINVAL;
    return -1;
  }
  sighandler_t h = handlers[sig];
  if (h == SIG_IGN) return 0;
  if (h == SIG_DFL) {
    if (sig == SIGCHLD || sig == SIGCONT || sig == SIGURG || sig == SIGWINCH) return 0;
    _Exit(128 + sig);
  }
  /* as on Linux with signal(): the handler stays installed */
  h(sig);
  return 0;
}

int kill(pid_t pid, int sig) {
  if (pid != getpid() && pid != 0 && pid != -1) {
    errno = ESRCH;
    return -1;
  }
  if (sig == 0) return 0;
  return raise(sig);
}

int sigemptyset(sigset_t *set) {
  *set = 0;
  return 0;
}
int sigfillset(sigset_t *set) {
  *set = ~(sigset_t)0;
  return 0;
}
int sigaddset(sigset_t *set, int sig) {
  if (bad(sig)) {
    errno = EINVAL;
    return -1;
  }
  *set |= (sigset_t)1 << (sig - 1);
  return 0;
}
int sigdelset(sigset_t *set, int sig) {
  if (bad(sig)) {
    errno = EINVAL;
    return -1;
  }
  *set &= ~((sigset_t)1 << (sig - 1));
  return 0;
}
int sigismember(const sigset_t *set, int sig) {
  if (bad(sig)) {
    errno = EINVAL;
    return -1;
  }
  return (int)(*set >> (sig - 1) & 1);
}
int sigprocmask(int how, const sigset_t *set, sigset_t *old) {
  if (old) *old = mask;
  if (!set) return 0;
  if (how == SIG_BLOCK) mask |= *set;
  else if (how == SIG_UNBLOCK) mask &= ~*set;
  else if (how == SIG_SETMASK) mask = *set;
  else {
    errno = EINVAL;
    return -1;
  }
  return 0;
}

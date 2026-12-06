/* signal.h — ctk-c's C library: C11's signals for a WASI command, which receives none from outside. signal() records
   a handler and raise() runs it (or the default action: SIGABRT ends as abort() does, with 134; another terminating
   signal ends the program with 128 + its number, as a shell reports it; SIGCHLD, SIGURG and SIGWINCH are ignored).
   The numbers are Linux's. (CTK-011: Lua's lua.c installs a SIGINT handler.) */
#ifndef __CTK_SIGNAL_H
#define __CTK_SIGNAL_H
typedef int sig_atomic_t;
typedef void (*__sighandler_t)(int);
#define SIG_DFL ((__sighandler_t)0)
/* not 1, as on Linux: a function pointer is a table index, and the first function's is 1 */
#define SIG_IGN ((__sighandler_t)-2)
#define SIG_ERR ((__sighandler_t)-1)
#define SIGHUP 1
#define SIGINT 2
#define SIGQUIT 3
#define SIGILL 4
#define SIGTRAP 5
#define SIGABRT 6
#define SIGBUS 7
#define SIGFPE 8
#define SIGKILL 9
#define SIGUSR1 10
#define SIGSEGV 11
#define SIGUSR2 12
#define SIGPIPE 13
#define SIGALRM 14
#define SIGTERM 15
#define SIGCHLD 17
#define SIGCONT 18
#define SIGSTOP 19
#define SIGTSTP 20
#define SIGURG 23
#define SIGWINCH 28
#define _NSIG 65
#define NSIG _NSIG
__sighandler_t signal(int sig, __sighandler_t handler);
int raise(int sig);
#endif

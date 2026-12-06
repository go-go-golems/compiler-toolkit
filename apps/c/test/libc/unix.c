/* unix.c — the POSIX calls added for QuickJS (CTK-011 rung 8), where their results can equal glibc's: the time
 * calls, the environment, realpath, directories, signals within the program, poll, the single-thread pthread calls,
 * fenv, malloc_usable_size, and the calls that fail the same way on both (dlopen of a missing file, tcgetattr on a
 * regular file, readlink of a file that is no link, waitpid without children). Run in an empty directory. */
#define _GNU_SOURCE /* glibc: POSIX and the GNU names (tm_gmtoff, malloc_usable_size) under -std=c11 */
#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <fenv.h>
#include <limits.h>
#include <malloc.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

extern char **environ;

static int cmp(const void *a, const void *b) { return strcmp(*(char *const *)a, *(char *const *)b); }

static volatile sig_atomic_t got;
static void on_signal(int sig) { got += sig; }

static int once_count;
static void once_init(void) { once_count++; }

static void touch(const char *path) {
  FILE *f = fopen(path, "w");
  if (f) {
    fputs("x", f);
    fclose(f);
  }
}

int main(void) {
  /* time */
  struct timespec a, b, res;
  int r1 = clock_gettime(CLOCK_MONOTONIC, &a), r2 = clock_gettime(CLOCK_REALTIME, &b), r3;
  printf("clock_gettime %d %d\n", r1, r2);
  printf("realtime after 2020: %d\n", b.tv_sec > 1577836800);
  r1 = clock_getres(CLOCK_MONOTONIC, &res);
  printf("clock_getres %d fine: %d\n", r1, res.tv_sec == 0 && res.tv_nsec <= 1000);
  struct timeval tv;
  r1 = gettimeofday(&tv, NULL);
  printf("gettimeofday %d usec ok: %d\n", r1, tv.tv_usec >= 0 && tv.tv_usec < 1000000);
  struct timespec d = {0, 2000000}, after;
  printf("nanosleep %d\n", nanosleep(&d, NULL));
  clock_gettime(CLOCK_MONOTONIC, &after);
  long long waited = (after.tv_sec - a.tv_sec) * 1000000000LL + (after.tv_nsec - a.tv_nsec);
  printf("waited at least 2 ms: %d\n", waited >= 2000000);
  d.tv_nsec = 1000000000;
  errno = 0;
  r1 = nanosleep(&d, NULL);
  printf("nanosleep bad %d %s\n", r1, strerror(errno));
  time_t t = 1765024496; /* 2025-12-06 12:34:56 UTC */
  struct tm tm;
  struct tm *g = gmtime_r(&t, &tm);
  printf("gmtime_r %d %04d-%02d-%02d %02d:%02d:%02d wday %d yday %d gmtoff %ld zone %s\n", g == &tm, tm.tm_year + 1900,
         tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec, tm.tm_wday, tm.tm_yday, tm.tm_gmtoff, tm.tm_zone);
  t = -86401;
  gmtime_r(&t, &tm);
  printf("before 1970: %04d-%02d-%02d %02d:%02d:%02d\n", tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec);

  /* the environment */
  r1 = setenv("CTK_UNIX_A", "one", 1);
  r2 = setenv("CTK_UNIX_B", "two", 1);
  printf("setenv %d %d\n", r1, r2);
  printf("getenv %s %s\n", getenv("CTK_UNIX_A"), getenv("CTK_UNIX_B"));
  r1 = setenv("CTK_UNIX_A", "uno", 0);
  printf("no overwrite %d %s\n", r1, getenv("CTK_UNIX_A"));
  r1 = setenv("CTK_UNIX_A", "eins", 1);
  printf("overwrite %d %s\n", r1, getenv("CTK_UNIX_A"));
  errno = 0;
  r1 = setenv("A=B", "x", 1);
  printf("bad name %d %s\n", r1, strerror(errno));
  int seen = 0;
  for (char **e = environ; *e; e++)
    if (!strncmp(*e, "CTK_UNIX_", 9)) seen++;
  printf("in environ: %d\n", seen);
  r1 = unsetenv("CTK_UNIX_A");
  printf("unsetenv %d %s\n", r1, getenv("CTK_UNIX_A") ? "still there" : "gone");
  seen = 0;
  for (char **e = environ; *e; e++)
    if (!strncmp(*e, "CTK_UNIX_", 9)) seen++;
  printf("in environ: %d\n", seen);

  /* files: realpath, directories, readlink */
  mkdir("dir", 0755);
  mkdir("dir/sub", 0755);
  touch("dir/b.txt");
  touch("dir/a.txt");
  touch("dir/sub/c.txt");
  char here[PATH_MAX], buf[PATH_MAX];
  char *r = realpath(".", here);
  printf("realpath . %d absolute %d\n", r == here, here[0] == '/');
  size_t hn = strcmp(here, "/") ? strlen(here) : 0; /* "/" on WASI, the scratch directory with glibc */
  const char *paths[] = {"dir/sub/../a.txt", "./dir//sub/./c.txt", "dir/sub/..", "dir/missing", "dir/missing/../a.txt", "dir/a.txt/.."};
  for (int i = 0; i < 6; i++) {
    errno = 0;
    char *p = realpath(paths[i], buf);
    if (p && !strncmp(p, here, hn)) printf("realpath %s = .%s\n", paths[i], p + hn);
    else printf("realpath %s: %s\n", paths[i], p ? p : strerror(errno));
  }
  char *m = realpath("dir", NULL);
  printf("realpath allocated: %s\n", m && !strncmp(m, here, hn) ? m + hn : "?");
  free(m);
  DIR *dp = opendir("dir");
  char *names[16];
  int nn = 0;
  struct dirent *de;
  while (dp && (de = readdir(dp)) && nn < 16) names[nn++] = strdup(de->d_name);
  qsort(names, nn, sizeof *names, cmp);
  printf("readdir:");
  for (int i = 0; i < nn; i++) printf(" %s", names[i]);
  printf("\n");
  rewinddir(dp);
  int again = 0;
  while (readdir(dp)) again++;
  r1 = closedir(dp);
  printf("again %d, closedir %d\n", again, r1);
  errno = 0;
  r1 = opendir("nope") == NULL;
  printf("opendir missing %d %s\n", r1, strerror(errno));
  errno = 0;
  r1 = (int)readlink("dir/a.txt", buf, sizeof buf);
  printf("readlink file %d %s\n", r1, strerror(errno));
  errno = 0;
  r1 = (int)readlink("dir/none", buf, sizeof buf);
  printf("readlink missing %d %s\n", r1, strerror(errno));

  /* signals within the program */
  printf("signal %d\n", signal(SIGUSR1, on_signal) == SIG_DFL);
  r1 = raise(SIGUSR1);
  printf("raise %d got %d\n", r1, (int)got);
  r1 = kill(getpid(), SIGUSR1);
  printf("kill self %d got %d\n", r1, (int)got);
  r1 = signal(SIGUSR1, SIG_IGN) == on_signal;
  r2 = raise(SIGUSR1);
  printf("ignore %d raise %d got %d\n", r1, r2, (int)got);
  sigset_t set;
  sigemptyset(&set);
  sigaddset(&set, SIGINT);
  sigaddset(&set, SIGTERM);
  printf("sigset %d %d %d\n", sigismember(&set, SIGINT), sigismember(&set, SIGTERM), sigismember(&set, SIGUSR2));
  sigdelset(&set, SIGINT);
  printf("sigset %d %d\n", sigismember(&set, SIGINT), sigismember(&set, SIGTERM));

  /* poll: a file is ready; no descriptors and a timeout waits */
  int fd = open("dir/a.txt", O_RDONLY);
  struct pollfd pfd = {fd, POLLIN, 0};
  r1 = poll(&pfd, 1, 100);
  printf("poll %d revents %d\n", r1, pfd.revents & POLLIN);
  printf("poll nothing %d\n", poll(NULL, 0, 1));

  /* terminals and devices: a regular file is not one */
  struct termios tio;
  errno = 0;
  r1 = tcgetattr(fd, &tio);
  printf("tcgetattr %d %s\n", r1, strerror(errno));
  struct winsize ws;
  errno = 0;
  r1 = ioctl(fd, TIOCGWINSZ, &ws);
  printf("ioctl %d %s\n", r1, strerror(errno));
  close(fd);

  /* processes: none to wait for; no library to load */
  int status;
  errno = 0;
  r1 = (int)waitpid(-1, &status, WNOHANG);
  printf("waitpid %d %s\n", r1, strerror(errno));
  r1 = dlopen("./none.so", RTLD_NOW) == NULL;
  printf("dlopen %d dlerror %d\n", r1, dlerror() != NULL);
  printf("dlerror again %d\n", dlerror() == NULL);
  printf("status macros %d %d %d %d\n", WIFEXITED(3 << 8), WEXITSTATUS(3 << 8), WIFSIGNALED(9), WTERMSIG(9));

  /* threads: the one thread's synchronization */
  pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER;
  r1 = pthread_mutex_lock(&mu);
  r2 = pthread_mutex_trylock(&mu);
  r3 = pthread_mutex_unlock(&mu);
  printf("mutex %d %s %d\n", r1, strerror(r2), r3);
  pthread_mutexattr_t ma;
  pthread_mutexattr_init(&ma);
  pthread_mutexattr_settype(&ma, PTHREAD_MUTEX_RECURSIVE);
  pthread_mutex_t rm;
  pthread_mutex_init(&rm, &ma);
  r1 = pthread_mutex_lock(&rm);
  r2 = pthread_mutex_lock(&rm);
  r3 = pthread_mutex_unlock(&rm);
  printf("recursive %d %d %d %d\n", r1, r2, r3, pthread_mutex_unlock(&rm));
  pthread_once_t once = PTHREAD_ONCE_INIT;
  pthread_once(&once, once_init);
  pthread_once(&once, once_init);
  printf("once %d\n", once_count);
  pthread_key_t key;
  int v = 42;
  r1 = pthread_key_create(&key, NULL);
  r2 = pthread_setspecific(key, &v);
  printf("key %d %d %d\n", r1, r2, *(int *)pthread_getspecific(key));
  printf("self %d\n", pthread_equal(pthread_self(), pthread_self()));
  pthread_cond_t cv = PTHREAD_COND_INITIALIZER;
  struct timespec until;
  clock_gettime(CLOCK_REALTIME, &until);
  pthread_mutex_lock(&mu);
  printf("timedwait %s\n", strerror(pthread_cond_timedwait(&cv, &mu, &until)));
  pthread_mutex_unlock(&mu);

  /* atomics, fenv, malloc_usable_size */
  atomic_int ai = 5;
  r1 = atomic_fetch_add(&ai, 2);
  printf("atomic %d %d\n", r1, atomic_load(&ai));
  r1 = fegetround() == FE_TONEAREST;
  r2 = fesetround(FE_TONEAREST);
  printf("fenv %d %d %d\n", r1, r2, fetestexcept(FE_ALL_EXCEPT));
  char *p = malloc(100);
  printf("usable %d\n", malloc_usable_size(p) >= 100);
  free(p);
  return 0;
}

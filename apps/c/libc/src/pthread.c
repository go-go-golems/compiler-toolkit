/* pthread.c — POSIX threads for a module that has one thread (CTK-011, for QuickJS's os.Worker and its message
   queues): no thread can be created (EAGAIN); the synchronization calls are exact for the one thread there is. */
#include <errno.h>
#include <pthread.h>
#include <stdlib.h>
#include <time.h>

int pthread_create(pthread_t *restrict t, const pthread_attr_t *restrict attr, void *(*start)(void *), void *restrict arg) {
  (void)t, (void)attr, (void)start, (void)arg;
  return EAGAIN;
}
int pthread_join(pthread_t t, void **result) {
  (void)result;
  return t == 1 ? EDEADLK : ESRCH;
}
int pthread_detach(pthread_t t) { return t == 1 ? 0 : ESRCH; }
pthread_t pthread_self(void) { return 1; }
int pthread_equal(pthread_t a, pthread_t b) { return a == b; }
_Noreturn void pthread_exit(void *result) {
  (void)result;
  exit(0);
}

int pthread_attr_init(pthread_attr_t *a) {
  a->detach = PTHREAD_CREATE_JOINABLE;
  a->stacksize = 65536;
  return 0;
}
int pthread_attr_destroy(pthread_attr_t *a) {
  (void)a;
  return 0;
}
int pthread_attr_setdetachstate(pthread_attr_t *a, int state) {
  if (state != PTHREAD_CREATE_JOINABLE && state != PTHREAD_CREATE_DETACHED) return EINVAL;
  a->detach = state;
  return 0;
}
int pthread_attr_getdetachstate(const pthread_attr_t *a, int *state) {
  *state = a->detach;
  return 0;
}
int pthread_attr_setstacksize(pthread_attr_t *a, size_t size) {
  a->stacksize = size;
  return 0;
}
int pthread_attr_getstacksize(const pthread_attr_t *restrict a, size_t *restrict size) {
  *size = a->stacksize;
  return 0;
}

int pthread_mutexattr_init(pthread_mutexattr_t *a) {
  a->type = PTHREAD_MUTEX_DEFAULT;
  return 0;
}
int pthread_mutexattr_destroy(pthread_mutexattr_t *a) {
  (void)a;
  return 0;
}
int pthread_mutexattr_settype(pthread_mutexattr_t *a, int type) {
  if (type < PTHREAD_MUTEX_NORMAL || type > PTHREAD_MUTEX_ERRORCHECK) return EINVAL;
  a->type = type;
  return 0;
}
int pthread_mutexattr_gettype(const pthread_mutexattr_t *restrict a, int *restrict type) {
  *type = a->type;
  return 0;
}
int pthread_mutex_init(pthread_mutex_t *restrict m, const pthread_mutexattr_t *restrict a) {
  m->type = a ? a->type : PTHREAD_MUTEX_DEFAULT;
  m->count = 0;
  return 0;
}
int pthread_mutex_destroy(pthread_mutex_t *m) { return m->count ? EBUSY : 0; }
int pthread_mutex_trylock(pthread_mutex_t *m) {
  if (m->count && m->type != PTHREAD_MUTEX_RECURSIVE) return EBUSY;
  m->count++;
  return 0;
}
int pthread_mutex_lock(pthread_mutex_t *m) {
  /* the only thread holds it: waiting would never end */
  if (m->count && m->type != PTHREAD_MUTEX_RECURSIVE) return EDEADLK;
  m->count++;
  return 0;
}
int pthread_mutex_unlock(pthread_mutex_t *m) {
  if (!m->count) return EPERM;
  m->count--;
  return 0;
}

int pthread_condattr_init(pthread_condattr_t *a) {
  a->clock = CLOCK_REALTIME;
  return 0;
}
int pthread_condattr_destroy(pthread_condattr_t *a) {
  (void)a;
  return 0;
}
int pthread_condattr_setclock(pthread_condattr_t *a, clockid_t clock) {
  if (clock != CLOCK_REALTIME && clock != CLOCK_MONOTONIC) return EINVAL;
  a->clock = clock;
  return 0;
}
int pthread_cond_init(pthread_cond_t *restrict c, const pthread_condattr_t *restrict a) {
  c->clock = a ? a->clock : CLOCK_REALTIME;
  return 0;
}
int pthread_cond_destroy(pthread_cond_t *c) {
  (void)c;
  return 0;
}
int pthread_cond_wait(pthread_cond_t *restrict c, pthread_mutex_t *restrict m) {
  (void)c, (void)m;
  return EDEADLK;
}
/* nobody can signal: the wait ends at abstime (on the condition's clock) */
int pthread_cond_timedwait(pthread_cond_t *restrict c, pthread_mutex_t *restrict m, const struct timespec *restrict abstime) {
  (void)m;
  if (abstime->tv_nsec < 0 || abstime->tv_nsec > 999999999) return EINVAL;
  struct timespec now;
  if (clock_gettime(c->clock, &now) != 0) return EINVAL;
  if (now.tv_sec < abstime->tv_sec || (now.tv_sec == abstime->tv_sec && now.tv_nsec < abstime->tv_nsec)) {
    long long ns = (abstime->tv_sec - now.tv_sec) * 1000000000LL + (abstime->tv_nsec - now.tv_nsec);
    struct timespec d = {(time_t)(ns / 1000000000LL), (long)(ns % 1000000000LL)};
    nanosleep(&d, 0);
  }
  return ETIMEDOUT;
}
int pthread_cond_signal(pthread_cond_t *c) {
  (void)c;
  return 0;
}
int pthread_cond_broadcast(pthread_cond_t *c) {
  (void)c;
  return 0;
}

int pthread_once(pthread_once_t *once, void (*init)(void)) {
  if (!*once) {
    *once = 1;
    init();
  }
  return 0;
}

static const void *values[PTHREAD_KEYS_MAX];
static unsigned char used[PTHREAD_KEYS_MAX];
int pthread_key_create(pthread_key_t *key, void (*destructor)(void *)) {
  (void)destructor; /* the one thread never exits by pthread_exit's path with values to destroy */
  for (unsigned i = 0; i < PTHREAD_KEYS_MAX; i++)
    if (!used[i]) {
      used[i] = 1;
      values[i] = 0;
      *key = i;
      return 0;
    }
  return EAGAIN;
}
int pthread_key_delete(pthread_key_t key) {
  if (key >= PTHREAD_KEYS_MAX || !used[key]) return EINVAL;
  used[key] = 0;
  return 0;
}
void *pthread_getspecific(pthread_key_t key) { return key < PTHREAD_KEYS_MAX && used[key] ? (void *)values[key] : 0; }
int pthread_setspecific(pthread_key_t key, const void *value) {
  if (key >= PTHREAD_KEYS_MAX || !used[key]) return EINVAL;
  values[key] = value;
  return 0;
}

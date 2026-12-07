/* pthread.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_PTHREAD_H
#define CTK_SYS_PTHREAD_H
#define NULL ((void *)0)
typedef unsigned long pthread_t;
typedef union { char __size[56]; long __align; } pthread_attr_t;
int pthread_create(pthread_t *t, const pthread_attr_t *attr, void *(*start)(void *), void *arg);
int pthread_join(pthread_t t, void **ret);
#endif

/* unistd.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_UNISTD_H
#define CTK_SYS_UNISTD_H
#include <sys/types.h>
#define NULL ((void *)0)
pid_t fork(void);
int execvp(const char *file, char *const argv[]);
void _exit(int status);
int close(int fd);
ssize_t read(int fd, void *buf, size_t n);
ssize_t write(int fd, const void *buf, size_t n);
int unlink(const char *path);
int access(const char *path, int mode);
char *getcwd(char *buf, size_t n);
#endif

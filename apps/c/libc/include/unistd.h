/* unistd.h — ctk-c's C library: the POSIX file calls on WASI's descriptors and preopened directories (libc/src/fd.c).
   The current directory is "/" (the host's preopened directory); there are no processes, users or signals. */
#ifndef __CTK_UNISTD_H
#define __CTK_UNISTD_H
#include <stddef.h>
#include <sys/types.h>

#define STDIN_FILENO 0
#define STDOUT_FILENO 1
#define STDERR_FILENO 2
#ifndef SEEK_SET
#define SEEK_SET 0
#define SEEK_CUR 1
#define SEEK_END 2
#endif
#define F_OK 0
#define X_OK 1
#define W_OK 2
#define R_OK 4

ssize_t read(int fd, void *buf, size_t n);
ssize_t write(int fd, const void *buf, size_t n);
ssize_t pread(int fd, void *buf, size_t n, off_t off);
ssize_t pwrite(int fd, const void *buf, size_t n, off_t off);
int close(int fd);
off_t lseek(int fd, off_t off, int whence);
int unlink(const char *path);
int rmdir(const char *path);
int access(const char *path, int mode);
char *getcwd(char *buf, size_t size);
int chdir(const char *path);
int isatty(int fd);
int ftruncate(int fd, off_t size);
int truncate(const char *path, off_t size);
int fsync(int fd);
int fdatasync(int fd);
pid_t getpid(void);
pid_t getppid(void);
uid_t getuid(void);
uid_t geteuid(void);
gid_t getgid(void);
gid_t getegid(void);
_Noreturn void _exit(int code);
unsigned sleep(unsigned seconds);
int usleep(useconds_t usec);
long sysconf(int name);
#define _SC_PAGESIZE 30
#define _SC_PAGE_SIZE _SC_PAGESIZE
#define _SC_CLK_TCK 2
#define _SC_OPEN_MAX 4
/* no processes, pipes or links under WASI: these fail with ENOSYS (libc/src/process.c); readlink fails with EINVAL
   on a path that exists, since no path is a symbolic link */
pid_t fork(void);
int execv(const char *path, char *const argv[]);
int execve(const char *path, char *const argv[], char *const envp[]);
int execvp(const char *file, char *const argv[]);
int pipe(int fds[2]);
int dup(int fd);
int dup2(int fd, int fd2);
int setuid(uid_t uid);
int setgid(gid_t gid);
ssize_t readlink(const char *restrict path, char *restrict buf, size_t size);
int symlink(const char *target, const char *path);
int link(const char *target, const char *path);
/* the environment (libc/src/env.c), read from WASI at the first use: a macro, as on macOS, so that it is filled
   before a program reads it; `extern char **environ;` in a program still declares the same thing */
char ***__ctk_environ(void);
#define environ (*__ctk_environ())
#endif

/* fd.c — the POSIX file calls on WASI (CTK-011): paths are resolved against the directories the host preopens (fd 3
   on; ctk-c's hosts and the harness's wazero preopen one, named "/"), the current directory being "/"; open, read,
   write, lseek, close, stat, mkdir, unlink, rmdir, access, and the few process calls a WASI command can answer.
   stdio calls the __ctk_ forms, which a program cannot replace by defining a function of the POSIX name. */
#include <errno.h>
#include <fcntl.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include "__libc.h"

/* ------------------------------------------------------------------ the preopened directories */
#define MAXPRE 16
static struct {
  int fd;
  char *name; /* without leading "/" or "./" and trailing "/"; "" for the root */
} pre[MAXPRE];
static int npre = -1;

static void scan_preopens(void) {
  npre = 0;
  for (int fd = 3; npre < MAXPRE; fd++) {
    __wasi_prestat p;
    if (__wasi_fd_prestat_get(fd, &p) != 0) break;
    if (p.tag != 0) continue;
    char *name = malloc(p.name_len + 1);
    if (!name) break;
    if (__wasi_fd_prestat_dir_name(fd, name, p.name_len) != 0) {
      free(name);
      continue;
    }
    name[p.name_len] = 0;
    char *s = name;
    for (;;) {
      if (*s == '/') s++;
      else if (s[0] == '.' && (s[1] == '/' || !s[1])) s++;
      else break;
    }
    size_t n = strlen(s);
    while (n && s[n - 1] == '/') n--;
    memmove(name, s, n);
    name[n] = 0;
    pre[npre].fd = fd;
    pre[npre].name = name;
    npre++;
  }
}

int __ctk_resolve(const char *path, const char **rel) {
  if (npre < 0) scan_preopens();
  if (!path || !*path) {
    errno = ENOENT;
    return -1;
  }
  /* relative to the current directory, "/": the same as absolute */
  const char *p = path;
  for (;;) {
    if (*p == '/') p++;
    else if (p[0] == '.' && p[1] == '/') p += 2;
    else break;
  }
  int best = -1;
  size_t blen = 0;
  for (int i = 0; i < npre; i++) {
    size_t n = strlen(pre[i].name);
    if (n && (strncmp(p, pre[i].name, n) || (p[n] && p[n] != '/'))) continue;
    if (best < 0 || n > blen) {
      best = i;
      blen = n;
    }
  }
  if (best < 0) {
    errno = ENOENT;
    return -1;
  }
  p += blen;
  while (*p == '/') p++;
  *rel = *p ? p : ".";
  return pre[best].fd;
}

/* ------------------------------------------------------------------ descriptors */
int __ctk_open(const char *path, int flags, unsigned mode) {
  (void)mode;
  const char *rel;
  int dir = __ctk_resolve(path, &rel);
  if (dir < 0) return -1;
  uint64_t rights = __WASI_RIGHTS_OTHER;
  int acc = flags & O_ACCMODE;
  if (acc == O_RDONLY || acc == O_RDWR) rights |= __WASI_RIGHT_FD_READ;
  if (acc == O_WRONLY || acc == O_RDWR) rights |= __WASI_RIGHT_FD_WRITE;
  uint32_t oflags = (flags & O_CREAT ? __WASI_O_CREAT : 0) | (flags & O_EXCL ? __WASI_O_EXCL : 0) |
                    (flags & O_TRUNC ? __WASI_O_TRUNC : 0) | (flags & O_DIRECTORY ? __WASI_O_DIRECTORY : 0);
  int fd;
  int e = __wasi_path_open(dir, flags & O_NOFOLLOW ? 0 : 1, rel, strlen(rel), oflags, rights, rights,
                           flags & O_APPEND ? __WASI_FD_APPEND : 0, &fd);
  if (e) {
    errno = e;
    return -1;
  }
  return fd;
}

long __ctk_read(int fd, void *buf, size_t n) {
  __wasi_iovec v = {buf, n};
  size_t got = 0;
  int e = __wasi_fd_read(fd, &v, 1, &got);
  if (e) {
    errno = e;
    return -1;
  }
  return (long)got;
}

long __ctk_write(int fd, const void *buf, size_t n) {
  __wasi_iovec v = {buf, n};
  size_t done = 0;
  int e = __wasi_fd_write(fd, &v, 1, &done);
  if (e) {
    errno = e;
    return -1;
  }
  return (long)done;
}

long long __ctk_lseek(int fd, long long off, int whence) {
  uint64_t pos = 0;
  int e = __wasi_fd_seek(fd, off, whence, &pos);
  if (e) {
    errno = e;
    return -1;
  }
  return (long long)pos;
}

int __ctk_close(int fd) {
  int e = __wasi_fd_close(fd);
  if (e) {
    errno = e;
    return -1;
  }
  return 0;
}

/* a call on a path relative to its preopened directory: -1 and errno, or 0 */
#define PATH_CALL(path, call)                                                                                          \
  do {                                                                                                                 \
    const char *rel;                                                                                                   \
    int dir = __ctk_resolve(path, &rel);                                                                               \
    if (dir < 0) return -1;                                                                                            \
    int e = call;                                                                                                      \
    if (e) {                                                                                                           \
      errno = e;                                                                                                       \
      return -1;                                                                                                       \
    }                                                                                                                  \
    return 0;                                                                                                          \
  } while (0)

int __ctk_unlink(const char *path) { PATH_CALL(path, __wasi_path_unlink_file(dir, rel, strlen(rel))); }
int __ctk_rmdir(const char *path) { PATH_CALL(path, __wasi_path_remove_directory(dir, rel, strlen(rel))); }

int open(const char *path, int flags, ...) {
  unsigned mode = 0;
  if (flags & O_CREAT) {
    va_list ap;
    va_start(ap, flags);
    mode = va_arg(ap, unsigned);
    va_end(ap);
  }
  return __ctk_open(path, flags, mode);
}
int creat(const char *path, mode_t mode) { return __ctk_open(path, O_WRONLY | O_CREAT | O_TRUNC, mode); }

int fcntl(int fd, int cmd, ...) {
  __wasi_fdstat st;
  int e = __wasi_fd_fdstat_get(fd, &st);
  if (e) {
    errno = e;
    return -1;
  }
  switch (cmd) {
  case F_GETFD:
  case F_SETFD: return 0;
  case F_SETFL: {
    /* WASI keeps one of the status flags, O_APPEND; the access mode and the creation flags are ignored, as on Linux */
    va_list ap;
    va_start(ap, cmd);
    int fl = va_arg(ap, int);
    va_end(ap);
    e = __wasi_fd_fdstat_set_flags(fd, fl & O_APPEND ? __WASI_FD_APPEND : 0);
    if (e) {
      errno = e;
      return -1;
    }
    return 0;
  }
  case F_GETFL: {
    int r = st.rights_base & __WASI_RIGHT_FD_READ ? (st.rights_base & __WASI_RIGHT_FD_WRITE ? O_RDWR : O_RDONLY) : O_WRONLY;
    return r | (st.flags & __WASI_FD_APPEND ? O_APPEND : 0);
  }
  default: errno = EINVAL; return -1;
  }
}

ssize_t read(int fd, void *buf, size_t n) { return __ctk_read(fd, buf, n); }
ssize_t write(int fd, const void *buf, size_t n) { return __ctk_write(fd, buf, n); }
int close(int fd) { return __ctk_close(fd); }
off_t lseek(int fd, off_t off, int whence) { return __ctk_lseek(fd, off, whence); }

__WASI(fd_pread) int __wasi_fd_pread(int fd, const __wasi_iovec *iovs, size_t n, uint64_t off, size_t *done);
__WASI(fd_pwrite) int __wasi_fd_pwrite(int fd, const __wasi_iovec *iovs, size_t n, uint64_t off, size_t *done);

ssize_t pread(int fd, void *buf, size_t n, off_t off) {
  __wasi_iovec v = {buf, n};
  size_t got = 0;
  int e = off < 0 ? EINVAL : __wasi_fd_pread(fd, &v, 1, (uint64_t)off, &got);
  if (e) {
    errno = e;
    return -1;
  }
  return (ssize_t)got;
}

ssize_t pwrite(int fd, const void *buf, size_t n, off_t off) {
  __wasi_iovec v = {buf, n};
  size_t done = 0;
  int e = off < 0 ? EINVAL : __wasi_fd_pwrite(fd, &v, 1, (uint64_t)off, &done);
  if (e) {
    errno = e;
    return -1;
  }
  return (ssize_t)done;
}

int unlink(const char *path) { return __ctk_unlink(path); }
int rmdir(const char *path) { return __ctk_rmdir(path); }
int mkdir(const char *path, mode_t mode) {
  (void)mode;
  PATH_CALL(path, __wasi_path_create_directory(dir, rel, strlen(rel)));
}

int ftruncate(int fd, off_t size) {
  int e = size < 0 ? EINVAL : __wasi_fd_filestat_set_size(fd, (uint64_t)size);
  if (e) {
    errno = e;
    return -1;
  }
  return 0;
}

int truncate(const char *path, off_t size) {
  int fd = __ctk_open(path, O_WRONLY, 0);
  if (fd < 0) return -1;
  int r = ftruncate(fd, size);
  __ctk_close(fd);
  return r;
}

int fsync(int fd) {
  int e = __wasi_fd_sync(fd);
  if (e) {
    errno = e;
    return -1;
  }
  return 0;
}
int fdatasync(int fd) { return fsync(fd); }

/* ------------------------------------------------------------------ stat */
static void to_stat(const __wasi_filestat *w, struct stat *st) {
  memset(st, 0, sizeof *st);
  st->st_dev = w->dev;
  st->st_ino = w->ino;
  st->st_nlink = w->nlink;
  st->st_mode = w->filetype == __WASI_FT_DIR ? S_IFDIR | 0755 : w->filetype == __WASI_FT_FILE ? S_IFREG | 0644
               : w->filetype == __WASI_FT_CHAR ? S_IFCHR | 0666 : w->filetype == 1 ? S_IFBLK | 0644
               : w->filetype == 7 ? S_IFLNK | 0777 : S_IFSOCK | 0644;
  st->st_size = (off_t)w->size;
  st->st_blksize = 4096;
  st->st_blocks = (blkcnt_t)((w->size + 511) / 512);
  st->st_atim.tv_sec = (time_t)(w->atim / 1000000000u);
  st->st_atim.tv_nsec = (long)(w->atim % 1000000000u);
  st->st_mtim.tv_sec = (time_t)(w->mtim / 1000000000u);
  st->st_mtim.tv_nsec = (long)(w->mtim % 1000000000u);
  st->st_ctim.tv_sec = (time_t)(w->ctim / 1000000000u);
  st->st_ctim.tv_nsec = (long)(w->ctim % 1000000000u);
}

static int path_stat(const char *path, struct stat *st, int follow) {
  const char *rel;
  int dir = __ctk_resolve(path, &rel);
  if (dir < 0) return -1;
  __wasi_filestat w;
  int e = __wasi_path_filestat_get(dir, follow, rel, strlen(rel), &w);
  if (e) {
    errno = e;
    return -1;
  }
  to_stat(&w, st);
  return 0;
}

int stat(const char *restrict path, struct stat *restrict st) { return path_stat(path, st, 1); }
int lstat(const char *restrict path, struct stat *restrict st) { return path_stat(path, st, 0); }

int fstat(int fd, struct stat *st) {
  __wasi_filestat w;
  int e = __wasi_fd_filestat_get(fd, &w);
  if (e) {
    errno = e;
    return -1;
  }
  to_stat(&w, st);
  return 0;
}

/* no permissions: whatever exists may be read, written and executed */
int access(const char *path, int mode) {
  (void)mode;
  struct stat st;
  return path_stat(path, &st, 1);
}
int chmod(const char *path, mode_t mode) {
  (void)mode;
  return access(path, F_OK);
}
int fchmod(int fd, mode_t mode) {
  (void)mode;
  struct stat st;
  return fstat(fd, &st);
}
mode_t umask(mode_t mask) {
  (void)mask;
  return 022;
}

/* ------------------------------------------------------------------ the current directory, terminals, processes */
char *getcwd(char *buf, size_t size) {
  if (!buf) {
    buf = malloc(size > 2 ? size : 2);
    if (!buf) {
      errno = ENOMEM;
      return 0;
    }
    size = size > 2 ? size : 2;
  }
  if (size < 2) {
    errno = ERANGE;
    return 0;
  }
  buf[0] = '/';
  buf[1] = 0;
  return buf;
}

/* the current directory stays "/": only "/" (and the paths that name it) can be changed to */
int chdir(const char *path) {
  struct stat st;
  if (path_stat(path, &st, 1)) return -1;
  if (!S_ISDIR(st.st_mode)) {
    errno = ENOTDIR;
    return -1;
  }
  const char *rel;
  __ctk_resolve(path, &rel);
  if (strcmp(rel, ".")) {
    errno = EACCES;
    return -1;
  }
  return 0;
}

int isatty(int fd) {
  __wasi_fdstat st;
  int e = __wasi_fd_fdstat_get(fd, &st);
  if (e) {
    errno = e;
    return 0;
  }
  if (st.filetype != __WASI_FT_CHAR) {
    errno = ENOTTY;
    return 0;
  }
  return 1;
}

pid_t getpid(void) { return 1; }
pid_t getppid(void) { return 0; }
uid_t getuid(void) { return 0; }
uid_t geteuid(void) { return 0; }
gid_t getgid(void) { return 0; }
gid_t getegid(void) { return 0; }

_Noreturn void _exit(int code) { __wasi_proc_exit(code); }

/* WASI preview1 sleeps through poll_oneoff, which ctk-c's hosts do not have: the clock is watched instead */
static void wait_ns(uint64_t ns) {
  uint64_t t0 = 0, t = 0;
  if (__wasi_clock_time_get(1, 1000, &t0)) return;
  do
    if (__wasi_clock_time_get(1, 1000, &t)) return;
  while (t - t0 < ns);
}
unsigned sleep(unsigned seconds) {
  wait_ns((uint64_t)seconds * 1000000000u);
  return 0;
}
int usleep(useconds_t usec) {
  wait_ns((uint64_t)usec * 1000u);
  return 0;
}

long sysconf(int name) {
  switch (name) {
  case _SC_PAGESIZE: return 65536;
  case _SC_CLK_TCK: return 100;
  default: errno = EINVAL; return -1;
  }
}

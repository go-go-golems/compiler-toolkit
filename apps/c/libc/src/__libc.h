/* __libc.h — what the C library's sources share: the WASI preview1 imports it uses, and the stream structure. Not a
   public header (it lives next to the sources, which include it as "__libc.h"). */
#ifndef __CTK_LIBC_INTERNAL_H
#define __CTK_LIBC_INTERNAL_H
#include <stddef.h>
#include <stdint.h>

#define __WASI(name) __attribute__((import_module("wasi_snapshot_preview1"), import_name(#name)))

typedef struct { const void *buf; size_t len; } __wasi_iovec;
__WASI(fd_write) int __wasi_fd_write(int fd, const __wasi_iovec *iovs, size_t n, size_t *done);
__WASI(fd_read) int __wasi_fd_read(int fd, const __wasi_iovec *iovs, size_t n, size_t *done);
__WASI(proc_exit) _Noreturn void __wasi_proc_exit(int code);
__WASI(args_sizes_get) int __wasi_args_sizes_get(size_t *argc, size_t *bufsize);
__WASI(args_get) int __wasi_args_get(char **argv, char *buf);
__WASI(environ_sizes_get) int __wasi_environ_sizes_get(size_t *n, size_t *bufsize);
__WASI(environ_get) int __wasi_environ_get(char **env, char *buf);
__WASI(clock_time_get) int __wasi_clock_time_get(int clock, uint64_t precision, uint64_t *time);

/* the file calls (CTK-011): over the directories the host preopens (fd 3 on), every path relative to one of them */
typedef struct {
  uint64_t dev, ino;
  uint8_t filetype; /* __WASI_FT_* */
  uint64_t nlink, size, atim, mtim, ctim;
} __wasi_filestat;
typedef struct {
  uint8_t filetype;
  uint16_t flags;
  uint64_t rights_base, rights_inheriting;
} __wasi_fdstat;
typedef struct {
  uint8_t tag; /* 0: a directory */
  uint32_t name_len;
} __wasi_prestat;
__WASI(fd_close) int __wasi_fd_close(int fd);
__WASI(fd_seek) int __wasi_fd_seek(int fd, int64_t off, int whence, uint64_t *pos);
__WASI(fd_fdstat_get) int __wasi_fd_fdstat_get(int fd, __wasi_fdstat *st);
__WASI(fd_fdstat_set_flags) int __wasi_fd_fdstat_set_flags(int fd, int fdflags);
__WASI(fd_filestat_get) int __wasi_fd_filestat_get(int fd, __wasi_filestat *st);
__WASI(fd_filestat_set_size) int __wasi_fd_filestat_set_size(int fd, uint64_t size);
__WASI(fd_sync) int __wasi_fd_sync(int fd);
__WASI(fd_prestat_get) int __wasi_fd_prestat_get(int fd, __wasi_prestat *p);
__WASI(fd_prestat_dir_name) int __wasi_fd_prestat_dir_name(int fd, char *buf, size_t len);
__WASI(fd_readdir) int __wasi_fd_readdir(int fd, void *buf, size_t len, uint64_t cookie, size_t *used);
__WASI(path_open) int __wasi_path_open(int dirfd, uint32_t lookup, const char *path, size_t len, uint32_t oflags,
                                       uint64_t rights, uint64_t inheriting, uint32_t fdflags, int *fd);
__WASI(path_filestat_get) int __wasi_path_filestat_get(int dirfd, uint32_t lookup, const char *path, size_t len, __wasi_filestat *st);
__WASI(path_unlink_file) int __wasi_path_unlink_file(int dirfd, const char *path, size_t len);
__WASI(path_create_directory) int __wasi_path_create_directory(int dirfd, const char *path, size_t len);
__WASI(path_remove_directory) int __wasi_path_remove_directory(int dirfd, const char *path, size_t len);
__WASI(path_rename) int __wasi_path_rename(int fd1, const char *p1, size_t l1, int fd2, const char *p2, size_t l2);
#define __WASI_FT_CHAR 2
#define __WASI_FT_DIR 3
#define __WASI_FT_FILE 4
#define __WASI_O_CREAT 1
#define __WASI_O_DIRECTORY 2
#define __WASI_O_EXCL 4
#define __WASI_O_TRUNC 8
#define __WASI_FD_APPEND 1
#define __WASI_RIGHT_FD_READ ((uint64_t)1 << 1)
#define __WASI_RIGHT_FD_WRITE ((uint64_t)1 << 6)
/* every right but reading and writing: a descriptor gets those two only when it asks for them */
#define __WASI_RIGHTS_OTHER ((uint64_t)0x1fffffff & ~(__WASI_RIGHT_FD_READ | __WASI_RIGHT_FD_WRITE))

/* the preopened directory that holds `path` and the path relative to it (`.` for the directory itself); -1 and errno
   when no preopened directory holds it (fd.c). The current directory is "/". */
int __ctk_resolve(const char *path, const char **rel);
/* open(2) with O_* flags, read, write, lseek and close on WASI descriptors, setting errno (fd.c); stdio calls these,
   not the POSIX names, which a program may define for itself */
int __ctk_open(const char *path, int flags, unsigned mode);
long __ctk_read(int fd, void *buf, size_t n);
long __ctk_write(int fd, const void *buf, size_t n);
long long __ctk_lseek(int fd, long long off, int whence);
int __ctk_close(int fd);
int __ctk_unlink(const char *path);
int __ctk_rmdir(const char *path);

/* a stream: a WASI file descriptor and a buffer, which holds either input (__F_IN: pos is the next byte, len the
   end) or output (__F_OUT: pos bytes not yet written), never both */
struct __ctk_file {
  int fd;
  int mode;            /* _IOFBF, _IOLBF, _IONBF */
  int flags;           /* __F_* */
  int unget;           /* a pushed-back character, or -1 */
  unsigned char *buf;
  size_t size;         /* the buffer's size */
  size_t pos;
  size_t len;
  struct __ctk_file *next; /* the open streams fopen made (exit flushes them) */
  unsigned char one;   /* the buffer of an unbuffered input stream */
};
#define __F_EOF 1
#define __F_ERR 2
#define __F_READ 4    /* may be read */
#define __F_WRITE 8   /* may be written */
#define __F_IN 16     /* the buffer holds input */
#define __F_OUT 32    /* the buffer holds output */
#define __F_OWNBUF 64 /* the buffer was allocated by fopen (fclose frees it) */
#define __F_APPEND 128

/* write everything buffered in f; 0, or EOF on an error */
int __ctk_flush(struct __ctk_file *f);
/* flush every stream (exit) */
void __ctk_flush_all(void);
/* the formatter behind every printf: out(ctx, bytes, n) receives the output; returns the length, or -1 */
int __ctk_format(void (*out)(void *ctx, const char *s, size_t n), void *ctx, const char *fmt, __builtin_va_list ap);
#endif

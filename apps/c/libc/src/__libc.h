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

/* a stream: a WASI file descriptor and a buffer */
struct __ctk_file {
  int fd;
  int mode;            /* _IOFBF, _IOLBF, _IONBF */
  int flags;           /* F_EOF, F_ERR, F_READ, F_WRITE */
  int unget;           /* a pushed-back character, or -1 */
  unsigned char *buf;
  size_t size;         /* the buffer's size */
  size_t pos;          /* writing: bytes in the buffer; reading: the next byte */
  size_t len;          /* reading: bytes in the buffer */
  struct __ctk_ramfile *ram; /* a file of the in-memory file system (stdio.c), or null */
  size_t rpos;         /* the position in it */
  int append;          /* opened with "a": every write goes to the end */
};
#define __F_EOF 1
#define __F_ERR 2
#define __F_READ 4
#define __F_WRITE 8

/* write everything buffered in f; 0, or EOF on an error */
int __ctk_flush(struct __ctk_file *f);
/* flush every stream (exit) */
void __ctk_flush_all(void);
/* the formatter behind every printf: out(ctx, bytes, n) receives the output; returns the length, or -1 */
int __ctk_format(void (*out)(void *ctx, const char *s, size_t n), void *ctx, const char *fmt, __builtin_va_list ap);
#endif

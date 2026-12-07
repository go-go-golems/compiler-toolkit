// vfs_posix_file_wasi.c — extmod/vfs_posix_file.c with WASI's errno numbers translated (errno_wasi.h)
#include <fcntl.h>
#include <stdarg.h>
#include <poll.h>
#include <unistd.h>
#include "py/runtime.h"
#include "errno_wasi.h"

#if defined(__wasi__)
static int port_open(const char *p, int flags, ...) {
    va_list ap;
    va_start(ap, flags);
    int mode = va_arg(ap, int);
    va_end(ap);
    CTK_TRANSLATE(int, open(p, flags, mode))
}
static ssize_t port_read(int fd, void *b, size_t n) CTK_TRANSLATE(ssize_t, read(fd, b, n))
static ssize_t port_write(int fd, const void *b, size_t n) CTK_TRANSLATE(ssize_t, write(fd, b, n))
static off_t port_lseek(int fd, off_t o, int w) CTK_TRANSLATE(off_t, lseek(fd, o, w))
static int port_fsync(int fd) CTK_TRANSLATE(int, fsync(fd))
static int port_close(int fd) CTK_TRANSLATE(int, close(fd))
// open(p, f) and open(p, f, mode): a mode always reaches port_open
#define open(...) port_open(__VA_ARGS__, 0)
#define read(f, b, n) port_read(f, b, n)
#define write(f, b, n) port_write(f, b, n)
#define lseek(f, o, w) port_lseek(f, o, w)
#define fsync(f) port_fsync(f)
#define close(f) port_close(f)
#endif

#include "extmod/vfs_posix_file.c"

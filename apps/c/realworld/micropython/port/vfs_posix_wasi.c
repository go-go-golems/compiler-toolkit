// vfs_posix_wasi.c — extmod/vfs_posix.c with WASI's errno numbers translated (errno_wasi.h)
#include <dirent.h>
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>
#include "py/runtime.h"
#include "errno_wasi.h"

#if defined(__wasi__)
static char *port_getcwd(char *buf, size_t n) {
    char *r = getcwd(buf, n);
    if (r == NULL) errno = mp_port_errno(errno);
    return r;
}
static DIR *port_opendir(const char *p) {
    DIR *r = opendir(p);
    if (r == NULL) errno = mp_port_errno(errno);
    return r;
}
static int port_stat(const char *p, struct stat *b) CTK_TRANSLATE(int, stat(p, b))
static int port_mkdir(const char *p, mode_t m) CTK_TRANSLATE(int, mkdir(p, m))
static int port_rename(const char *a, const char *b) CTK_TRANSLATE(int, rename(a, b))
static int port_rmdir(const char *p) CTK_TRANSLATE(int, rmdir(p))
static int port_unlink(const char *p) CTK_TRANSLATE(int, unlink(p))
static int port_chdir(const char *p) CTK_TRANSLATE(int, chdir(p))
#define getcwd(b, n) port_getcwd(b, n)
#define opendir(p) port_opendir(p)
#define stat(p, b) port_stat(p, b)
#define mkdir(p, m) port_mkdir(p, m)
#define rename(a, b) port_rename(a, b)
// passed as function pointers (vfs_posix_fun1_helper): object-like
#define rmdir port_rmdir
#define unlink port_unlink
#define chdir port_chdir
#endif

#include "extmod/vfs_posix.c"

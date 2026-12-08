// errno_wasi.h — WASI's errno numbers as MicroPython's (CTK-024).
//
// wasi-libc numbers errors as WASI does (ENOENT 44, EINVAL 28, EIO 29, EROFS 69, …), Linux as POSIX's historical
// values (ENOENT 2, EINVAL 22, EIO 5, EROFS 30, …). MicroPython's tests print OSError numbers and expect Linux's, which
// the port gets by MICROPY_USE_INTERNAL_ERRNO (MP_Exxx are Linux's numbers) and by translating what the C library
// reports: extmod/vfs_posix.c and vfs_posix_file.c are compiled through vfs_posix_wasi.c and vfs_posix_file_wasi.c,
// whose wrappers of the calls they make leave the translated number in errno on failure. Natively nothing changes.

#ifndef CTK_ERRNO_WASI_H
#define CTK_ERRNO_WASI_H

#include <errno.h>
#include "py/mperrno.h"

// a C library errno as MicroPython's (an unknown one stays as it is)
static inline int mp_port_errno(int e) {
    switch (e) {
        #define E(name) case name: return MP_##name;
        E(EPERM) E(ENOENT) E(ESRCH) E(EINTR) E(EIO) E(ENXIO) E(E2BIG) E(ENOEXEC) E(EBADF) E(ECHILD) E(EAGAIN)
        E(ENOMEM) E(EACCES) E(EFAULT) E(EBUSY) E(EEXIST) E(EXDEV) E(ENODEV) E(ENOTDIR) E(EISDIR) E(EINVAL)
        E(ENFILE) E(EMFILE) E(ENOTTY) E(ETXTBSY) E(EFBIG) E(ENOSPC) E(ESPIPE) E(EROFS) E(EMLINK) E(EPIPE) E(EDOM)
        E(ERANGE) E(EAFNOSUPPORT) E(EADDRINUSE) E(ECONNABORTED) E(ECONNRESET) E(ENOBUFS) E(EISCONN) E(ENOTCONN)
        E(ETIMEDOUT) E(ECONNREFUSED) E(EHOSTUNREACH) E(EALREADY) E(EINPROGRESS) E(ECANCELED)
        #undef E
        // WASI's ENOTSUP and EOPNOTSUPP are one number, as are EAGAIN and EWOULDBLOCK
        case EOPNOTSUPP: return MP_EOPNOTSUPP;
    }
    return e;
}

// the call's result; on failure errno is MicroPython's number
#define CTK_TRANSLATE(T, call) { T r_ = call; if (r_ == (T)-1) errno = mp_port_errno(errno); return r_; }

#endif

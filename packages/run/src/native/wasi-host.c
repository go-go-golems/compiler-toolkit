// wasi-host.c — runs a WASI command natively: a module compiled by apps/wasm's x86-64 backend into a shared object
// (ctkw_module_desc), linked with apps/wasm's runtime (libctkwasm). It provides the functions of
// wasi_snapshot_preview1 that ctk-c's C library (wasi-libc) imports, instantiates the module and calls its `_start`.
// Where wasi-libc depends on how a host answers (rights, flags, renumbering, errors), it answers as wasmtime does.
//
//   ctkc-wasi [--dir DIR] [--env NAME=VALUE]… [--profile-out FILE ADDR BYTES] MODULE.so ARGV0 [ARG…]
//
// The program's argv is ARGV0 ARG…; its environment is the --env strings (none by default). With --dir, DIR is the
// program's file system: preopened as fd 3 under the name "/", and every path the program names is resolved inside
// it by openat2(2) with RESOLVE_BENEATH | RESOLVE_NO_MAGICLINKS, so an absolute path and a `..` that leaves DIR are
// refused, and a symbolic link is followed only while what it names stays inside (the kernel checks it, not this
// file); a link the program makes may not name an absolute path. The calls that take a path and are not opens
// (unlink, rename, mkdir, rmdir, stat) open the path's directory that way and act on its last name, which must be a
// plain name. Without --dir there is no preopened directory.
//
// stdin, stdout and stderr are the process's. proc_exit ends the process with the program's code; a trap prints
// `wasm trap: MESSAGE` on stderr and exits with 134 (as the interpreter's and the RV32 emulator's runners do), so that every
// engine reports the same outcome. Host functions check every pointer the module passes against its memory's size.
//
// Modelled on packages/run/src/native/host.c (the spec-test host): the same dlopen, descriptor and ctkw_* calls.
//
// More imports (CTK-019): a file linked with this one may define `ctkc_host_lookup`, which is asked first for every
// import and returns a host function or null, and `ctkc_host_exit`, called by proc_exit before the process ends (weak
// symbols: ctkc-wasi has neither). Doom's SDL2 host (ctkc-doom,
// apps/c/realworld/doom/native/ctk_dg_sdl.c) provides the module `ctk_dg` that way; `ctkc_host_mem` and
// `ctkc_host_instance` give it the module's memory and instance.
//
// Profiling (CTK-028, ctk-c -fprofile): the module `ctk_profile` with `clock() -> f64` (CLOCK_MONOTONIC, nanoseconds),
// for the timed mode; with --profile-out, when the program ends (proc_exit, _start returning, or a trap) the BYTES
// bytes of its memory at ADDR (the counters mid's profileMid placed there) are written to FILE.

#define _GNU_SOURCE
#include "runtime.h"

#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/openat2.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

// WASI errno values (preview1)
enum {
  W_SUCCESS = 0,
  W_ACCES = 2,
  W_AGAIN = 6,
  W_BADF = 8,
  W_EXIST = 20,
  W_FAULT = 21,
  W_FBIG = 22,
  W_INTR = 27,
  W_ILSEQ = 25,
  W_INVAL = 28,
  W_IO = 29,
  W_ISDIR = 31,
  W_LOOP = 32,
  W_MFILE = 33,
  W_NAMETOOLONG = 37,
  W_NOENT = 44,
  W_NOMEM = 48,
  W_NOSPC = 51,
  W_NOSYS = 52,
  W_NOTDIR = 54,
  W_NOTEMPTY = 55,
  W_NOTSOCK = 57,
  W_NOTSUP = 58,
  W_OVERFLOW = 61,
  W_PERM = 63,
  W_ROFS = 69,
  W_SPIPE = 70,
  W_XDEV = 75,
  W_NOTCAPABLE = 76,
};

static ctkw_instance *inst;
static int nargs, nenv;
static char **args, **env;

/** the module's memory at [addr, addr + len), or null when that is out of bounds */
static uint8_t *mem(uint32_t addr, uint64_t len) {
  ctkw_memory *m = inst ? inst->memory : 0;
  if (!m || (uint64_t)addr + len > m->size) return 0;
  return m->base + addr;
}

uint8_t *ctkc_host_mem(uint32_t addr, uint64_t len) { return mem(addr, len); }
ctkw_instance *ctkc_host_instance(void) { return inst; }
extern ctkw_func *ctkc_host_lookup(const ctkw_import *im) __attribute__((weak));
extern void ctkc_host_exit(int code) __attribute__((weak));

// --profile-out: where the counters are, and the file they go to at the end
static const char *profile_out;
static uint32_t profile_addr, profile_bytes;

static void write_profile(void) {
  if (!profile_out) return;
  const uint8_t *p = mem(profile_addr, profile_bytes);
  FILE *f = p ? fopen(profile_out, "wb") : 0;
  if (!f || fwrite(p, 1, profile_bytes, f) != profile_bytes) fprintf(stderr, "ctkc-wasi: cannot write the profile to %s\n", profile_out);
  if (f) fclose(f);
  profile_out = 0;
}

static double profile_clock(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec * 1e9 + (double)ts.tv_nsec;
}


static int put32(uint32_t addr, uint32_t v) {
  uint8_t *p = mem(addr, 4);
  if (!p) return 0;
  memcpy(p, &v, 4);
  return 1;
}

static int get32(uint32_t addr, uint32_t *v) {
  uint8_t *p = mem(addr, 4);
  if (!p) return 0;
  memcpy(v, p, 4);
  return 1;
}

static int put64(uint32_t addr, uint64_t v) {
  uint8_t *p = mem(addr, 8);
  if (!p) return 0;
  memcpy(p, &v, 8);
  return 1;
}

/** a host errno as WASI's */
static int32_t werr(int e) {
  switch (e) {
  case 0: return W_SUCCESS;
  case EACCES: return W_ACCES;
  case EAGAIN: return W_AGAIN;
  case EBADF: return W_BADF;
  case EEXIST: return W_EXIST;
  case EFAULT: return W_FAULT;
  case EFBIG: return W_FBIG;
  case EINTR: return W_INTR;
  case EINVAL: return W_INVAL;
  case EISDIR: return W_ISDIR;
  case ELOOP: return W_LOOP; // a loop of links, or a link where none is followed
  case EMFILE: return W_MFILE;
  case ENAMETOOLONG: return W_NAMETOOLONG;
  case ENOENT: return W_NOENT;
  case ENOMEM: return W_NOMEM;
  case ENOSPC: return W_NOSPC;
  case ENOSYS: return W_NOSYS;
  case ENOTDIR: return W_NOTDIR;
  case ENOTEMPTY: return W_NOTEMPTY;
  case EOPNOTSUPP: return W_NOTSUP;
  case EOVERFLOW: return W_OVERFLOW;
  case EPERM: return W_PERM;
  case EROFS: return W_ROFS;
  case ESPIPE: return W_SPIPE;
  case EXDEV: return W_NOTCAPABLE; // an absolute path or a `..` out of the directory (RESOLVE_BENEATH)
  default: return W_IO;
  }
}

// ------------------------------------------------------------------ descriptors
// The program's descriptors: 0-2 are the process's standard streams; 3 is the preopened directory (--dir); the rest
// are what path_open returned. Each maps to a host descriptor. Their rights and flags are wasmtime's (wasi-libc's tests
// expect them, CTK-018): a descriptor has every right but reading without `read` and writing without `write`, and
// what it opens inherits the same; a directory is opened for reading only, the preopened one has both; stdin can read,
// stdout and stderr write.
#define MAXFD 256
#define RIGHT_FD_READ (1ull << 1)
#define RIGHT_FD_WRITE (1ull << 6)
#define RIGHT_FD_READDIR (1ull << 14)
#define RIGHT_POLL (1ull << 27) // poll_fd_readwrite
#define RIGHTS_ALL ((1ull << 30) - 1)
typedef struct {
  int used;
  int host;      // the host's descriptor
  int dir;       // a directory
  int preopen;   // the preopened directory
  int read, write;
  int nonblock;  // fdflags.nonblock, kept for fd_fdstat_get (reads and writes do not change)
  int stdio;     // one of the process's standard streams (fd_renumber may move it, or put a file in its place)
} wfd;
static wfd fds[MAXFD];

static wfd *getfd(uint32_t fd) { return fd < MAXFD && fds[fd].used ? &fds[fd] : 0; }

/** valid UTF-8 (WASI's paths are strings: wasmtime refuses others with EILSEQ) */
static int utf8(const uint8_t *s, uint32_t n) {
  for (uint32_t i = 0; i < n;) {
    uint8_t c = s[i];
    uint32_t k = c < 0x80 ? 0 : (c & 0xe0) == 0xc0 ? 1 : (c & 0xf0) == 0xe0 ? 2 : (c & 0xf8) == 0xf0 ? 3 : 4;
    if (k == 4 || i + k >= n + (k ? 0 : 1)) return 0;
    uint32_t cp = k ? c & (0x3f >> k) : c;
    for (uint32_t j = 1; j <= k; j++) {
      if ((s[i + j] & 0xc0) != 0x80) return 0;
      cp = cp << 6 | (s[i + j] & 0x3f);
    }
    if ((k == 1 && cp < 0x80) || (k == 2 && cp < 0x800) || (k == 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp < 0xe000)) return 0;
    i += k + 1;
  }
  return 1;
}

/** the path at [p, p + len) as a C string in buf (PATH_MAX), or an errno */
static int32_t cpath(uint32_t p, uint32_t len, char *buf) {
  uint8_t *s = mem(p, len);
  if (!s) return W_FAULT;
  if (len >= 4096) return W_NAMETOOLONG;
  if (memchr(s, 0, len)) return W_INVAL;
  if (!utf8(s, len)) return W_ILSEQ;
  memcpy(buf, s, len);
  buf[len] = 0;
  return W_SUCCESS;
}

/**
 * openat2 beneath the directory descriptor: no absolute paths, no `..` out of it, and no symbolic link that leads out
 * of it (RESOLVE_BENEATH holds for what a link names too; links inside are followed, as wasmtime does)
 */
static int open_beneath(int dirfd, const char *path, uint64_t flags, uint64_t mode) {
  struct open_how how = {.flags = flags | O_CLOEXEC, .mode = mode, .resolve = RESOLVE_BENEATH | RESOLVE_NO_MAGICLINKS};
  long r;
  do r = syscall(SYS_openat2, dirfd, path, &how, sizeof how);
  while (r < 0 && errno == EINTR);
  return (int)r;
}

/**
 * the directory that holds the path's last name, opened beneath dirfd (O_PATH), and that name in *last; for the
 * calls that act on a name in a directory (unlinkat, mkdirat, renameat): their own resolution then only sees one
 * plain name, which cannot leave the directory. Returns the host descriptor or -errno (WASI's).
 */
static int parent_beneath(uint32_t fd, char *path, const char **last) {
  wfd *d = getfd(fd);
  if (!d) return -W_BADF;
  if (!d->dir) return -W_NOTDIR;
  size_t n = strlen(path);
  while (n > 1 && path[n - 1] == '/') path[--n] = 0; // "dir/" names dir
  char *slash = strrchr(path, '/');
  const char *name = slash ? slash + 1 : path;
  if (!*name || !strcmp(name, ".") || !strcmp(name, "..")) {
    // not a name in a directory: refused, as leaving the directory when it does (as the in-memory host decides)
    int h = open_beneath(d->host, path, O_PATH, 0);
    if (h < 0) return -werr(errno);
    close(h);
    return -W_INVAL;
  }
  int pfd;
  if (slash == path) return -W_NOTCAPABLE; // "/name": absolute
  if (slash) {
    *slash = 0;
    pfd = open_beneath(d->host, path, O_PATH | O_DIRECTORY, 0);
    *slash = '/';
  } else
    pfd = open_beneath(d->host, ".", O_PATH | O_DIRECTORY, 0);
  if (pfd < 0) return -werr(errno);
  *last = name;
  return pfd;
}

static int newfd(int host, int dir, int read, int write) {
  for (int i = 3; i < MAXFD; i++)
    if (!fds[i].used) {
      fds[i] = (wfd){1, host, dir, 0, read, write, 0, 0};
      return i;
    }
  return -1;
}

static uint8_t filetype(mode_t m) {
  return S_ISDIR(m) ? 3 : S_ISREG(m) ? 4 : S_ISCHR(m) ? 2 : S_ISBLK(m) ? 1 : S_ISLNK(m) ? 7 : S_ISSOCK(m) ? 6 : 0;
}

/** a WASI filestat (64 bytes) at p from the host's stat */
static int32_t put_filestat(uint32_t p, const struct stat *st) {
  uint8_t *d = mem(p, 64);
  if (!d) return W_FAULT;
  memset(d, 0, 64);
  uint64_t v[8] = {(uint64_t)st->st_dev, (uint64_t)st->st_ino, 0, (uint64_t)st->st_nlink, (uint64_t)st->st_size,
                   (uint64_t)st->st_atim.tv_sec * 1000000000u + (uint64_t)st->st_atim.tv_nsec,
                   (uint64_t)st->st_mtim.tv_sec * 1000000000u + (uint64_t)st->st_mtim.tv_nsec,
                   (uint64_t)st->st_ctim.tv_sec * 1000000000u + (uint64_t)st->st_ctim.tv_nsec};
  memcpy(d, v, 64);
  d[16] = filetype(st->st_mode);
  return W_SUCCESS;
}

// ------------------------------------------------------------------ the functions
static int32_t args_sizes_get(uint32_t pcount, uint32_t psize) {
  uint32_t size = 0;
  for (int i = 0; i < nargs; i++) size += (uint32_t)strlen(args[i]) + 1;
  return put32(pcount, (uint32_t)nargs) && put32(psize, size) ? W_SUCCESS : W_FAULT;
}

static int32_t strings_get(int n, char **list, uint32_t pv, uint32_t pbuf) {
  for (int i = 0; i < n; i++) {
    size_t len = strlen(list[i]) + 1;
    uint8_t *d = mem(pbuf, len);
    if (!d || !put32(pv + 4 * (uint32_t)i, pbuf)) return W_FAULT;
    memcpy(d, list[i], len);
    pbuf += (uint32_t)len;
  }
  return W_SUCCESS;
}

static int32_t args_get(uint32_t pv, uint32_t pbuf) { return strings_get(nargs, args, pv, pbuf); }

static int32_t environ_sizes_get(uint32_t pcount, uint32_t psize) {
  uint32_t size = 0;
  for (int i = 0; i < nenv; i++) size += (uint32_t)strlen(env[i]) + 1;
  return put32(pcount, (uint32_t)nenv) && put32(psize, size) ? W_SUCCESS : W_FAULT;
}

static int32_t environ_get(uint32_t pv, uint32_t pbuf) { return strings_get(nenv, env, pv, pbuf); }

/** fd_write and fd_read: the iovecs ({buf, len}, 8 bytes each) moved through write(2) and read(2), or with an offset
    through pwrite(2) and pread(2) */
static int32_t rw(uint32_t fd, uint32_t iovs, uint32_t n, int64_t off, uint32_t pdone, int writing) {
  wfd *d = getfd(fd);
  if (!d || !(writing ? d->write : d->read)) return W_BADF;
  if (d->dir) return W_ISDIR;
  uint64_t total = 0;
  for (uint32_t i = 0; i < n; i++) {
    uint32_t buf, len;
    if (!get32(iovs + 8 * i, &buf) || !get32(iovs + 8 * i + 4, &len)) return W_FAULT;
    uint8_t *p = mem(buf, len);
    if (!p) return W_FAULT;
    uint32_t done = 0;
    while (done < len) {
      ssize_t r;
      if (writing) r = off < 0 ? write(d->host, p + done, len - done) : pwrite(d->host, p + done, len - done, off + (int64_t)total + done);
      else r = off < 0 ? read(d->host, p + done, len - done) : pread(d->host, p + done, len - done, off + (int64_t)total + done);
      if (r < 0) {
        if (errno == EINTR) continue;
        if (total + done) break; // what was moved before the error
        return werr(errno);
      }
      done += (uint32_t)r;
      if (!writing) break; // a short read: what there is now
    }
    total += done;
    if (done < len) break;
  }
  return put32(pdone, (uint32_t)total) ? W_SUCCESS : W_FAULT;
}

static int32_t fd_write(uint32_t fd, uint32_t iovs, uint32_t n, uint32_t p) { return rw(fd, iovs, n, -1, p, 1); }
static int32_t fd_read(uint32_t fd, uint32_t iovs, uint32_t n, uint32_t p) { return rw(fd, iovs, n, -1, p, 0); }
static int32_t fd_pwrite(uint32_t fd, uint32_t iovs, uint32_t n, int64_t off, uint32_t p) { return off < 0 ? W_INVAL : rw(fd, iovs, n, off, p, 1); }
static int32_t fd_pread(uint32_t fd, uint32_t iovs, uint32_t n, int64_t off, uint32_t p) { return off < 0 ? W_INVAL : rw(fd, iovs, n, off, p, 0); }

static int32_t fd_close(uint32_t fd) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  if (d->stdio) return W_SUCCESS; // the standard streams stay open
  close(d->host);
  d->used = 0;
  return W_SUCCESS;
}

static int32_t fd_seek(uint32_t fd, int64_t off, uint32_t whence, uint32_t pnew) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  if (d->stdio) return W_SPIPE;
  if (d->dir) return W_ISDIR;
  if (whence > 2) return W_INVAL;
  off_t r = lseek(d->host, off, whence == 0 ? SEEK_SET : whence == 1 ? SEEK_CUR : SEEK_END);
  if (r < 0) return werr(errno);
  return put64(pnew, (uint64_t)r) ? W_SUCCESS : W_FAULT;
}

static int32_t fd_tell(uint32_t fd, uint32_t p) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  if (d->stdio) return W_SPIPE;
  off_t r = lseek(d->host, 0, SEEK_CUR);
  if (r < 0) return werr(errno);
  return put64(p, (uint64_t)r) ? W_SUCCESS : W_FAULT;
}

static int32_t fd_fdstat_get(uint32_t fd, uint32_t p) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  uint8_t *b = mem(p, 24);
  if (!b) return W_FAULT;
  memset(b, 0, 24);
  struct stat st;
  b[0] = d->stdio ? 2 : fstat(d->host, &st) ? 0 : filetype(st.st_mode); // the standard streams: character devices
  int fl = d->stdio ? 0 : fcntl(d->host, F_GETFL);
  if (fl > 0 && (fl & O_APPEND)) b[2] |= 1;
  if (d->nonblock) b[2] |= 4;
  uint64_t r = d->stdio ? (d->read ? RIGHT_FD_READ : RIGHT_FD_WRITE) | RIGHT_POLL : RIGHTS_ALL;
  if (!d->stdio && !d->read) r &= ~(RIGHT_FD_READ | RIGHT_FD_READDIR);
  if (!d->stdio && !d->write && !d->preopen) r &= ~RIGHT_FD_WRITE;
  memcpy(b + 8, &r, 8);
  memcpy(b + 16, &r, 8);
  return W_SUCCESS;
}

static int32_t fd_fdstat_set_flags(uint32_t fd, uint32_t flags) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  // as wasmtime: only a file's flags change (the standard streams are the host process's own), only append and
  // nonblock (fcntl's F_SETFL, fdopen(fd, "a"), ioctl FIONBIO); the sync flags are refused
  if (d->stdio || d->dir) return W_BADF;
  if (flags & (2 | 8 | 16)) return W_INVAL;
  d->nonblock = (flags & 4) != 0;
  int fl = fcntl(d->host, F_GETFL);
  if (fl < 0) return werr(errno);
  fl = flags & 1 /* WASI's fdflags.append */ ? fl | O_APPEND : fl & ~O_APPEND;
  return fcntl(d->host, F_SETFL, fl) ? werr(errno) : W_SUCCESS;
}

static int32_t fd_filestat_get(uint32_t fd, uint32_t p) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  struct stat st;
  if (fstat(d->host, &st)) return werr(errno);
  return put_filestat(p, &st);
}

static int32_t fd_filestat_set_size(uint32_t fd, int64_t size) {
  wfd *d = getfd(fd);
  if (!d || d->stdio) return W_BADF;
  return ftruncate(d->host, size) ? werr(errno) : W_SUCCESS;
}

static int32_t fd_sync(uint32_t fd) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  return d->stdio || !fsync(d->host) ? W_SUCCESS : werr(errno);
}

static int32_t fd_prestat_get(uint32_t fd, uint32_t p) {
  wfd *d = getfd(fd);
  if (!d || !d->preopen) return W_BADF;
  return put32(p, 0) && put32(p + 4, 1) ? W_SUCCESS : W_FAULT; // a directory, named "/"
}

static int32_t fd_prestat_dir_name(uint32_t fd, uint32_t p, uint32_t len) {
  wfd *d = getfd(fd);
  if (!d || !d->preopen) return W_BADF;
  if (len < 1) return W_INVAL;
  uint8_t *b = mem(p, 1);
  if (!b) return W_FAULT;
  b[0] = '/';
  return W_SUCCESS;
}

// path_open's flags and the rights it looks at
enum { O_CREAT_ = 1, O_DIRECTORY_ = 2, O_EXCL_ = 4, O_TRUNC_ = 8, FD_APPEND_ = 1 };

static int32_t path_open(uint32_t dirfd, uint32_t lookup, uint32_t path, uint32_t len, uint32_t oflags, uint64_t rights,
                         uint64_t inheriting, uint32_t fdflags, uint32_t pfd) {
  (void)inheriting; // what a descriptor opens inherits its own rights (as wasmtime)
  wfd *d = getfd(dirfd);
  if (!d) return W_BADF;
  if (!d->dir) return W_NOTDIR;
  char buf[4096];
  int32_t e = cpath(path, len, buf);
  if (e) return e;
  int rd = (rights & RIGHT_FD_READ) != 0, wr = (rights & RIGHT_FD_WRITE) != 0;
  uint64_t flags = rd && wr ? O_RDWR : wr ? O_WRONLY : O_RDONLY;
  if (oflags & O_CREAT_) flags |= O_CREAT;
  if (oflags & O_EXCL_) flags |= O_EXCL;
  if (oflags & O_TRUNC_) flags |= O_TRUNC;
  if (oflags & O_DIRECTORY_) flags = (flags & ~(uint64_t)O_ACCMODE) | O_RDONLY | O_DIRECTORY;
  if (fdflags & FD_APPEND_) flags |= O_APPEND;
  if (!(lookup & 1)) flags |= O_NOFOLLOW; // lookupflags.symlink_follow
  int h = open_beneath(d->host, buf, flags, flags & O_CREAT ? 0644 : 0); // openat2 refuses a mode without O_CREAT (EINVAL)
  if (h < 0 && errno == EISDIR && !(oflags & O_DIRECTORY_)) return W_ISDIR;
  if (h < 0) return werr(errno);
  struct stat st;
  int isdir = !fstat(h, &st) && S_ISDIR(st.st_mode);
  int fd = newfd(h, isdir, rd || isdir, wr && !isdir);
  if (fd < 0) {
    close(h);
    return W_MFILE;
  }
  fds[fd].nonblock = (fdflags & 4) != 0;
  return put32(pfd, (uint32_t)fd) ? W_SUCCESS : W_FAULT;
}

static int32_t path_filestat_get(uint32_t dirfd, uint32_t lookup, uint32_t path, uint32_t len, uint32_t p) {
  wfd *d = getfd(dirfd);
  if (!d) return W_BADF;
  if (!d->dir) return W_NOTDIR;
  char buf[4096];
  int32_t e = cpath(path, len, buf);
  if (e) return e;
  int h = open_beneath(d->host, buf, O_PATH | (lookup & 1 ? 0 : O_NOFOLLOW), 0); // without follow: the link itself
  if (h < 0) return werr(errno);
  struct stat st;
  int r = fstat(h, &st);
  int err = errno;
  close(h);
  return r ? werr(err) : put_filestat(p, &st);
}

/** unlinkat, mkdirat or (rmdir) unlinkat with AT_REMOVEDIR on the path's last name in its directory */
static int32_t path_name_op(uint32_t dirfd, uint32_t path, uint32_t len, int op) {
  char buf[4096];
  int32_t e = cpath(path, len, buf);
  if (e) return e;
  const char *name;
  int pfd = parent_beneath(dirfd, buf, &name);
  if (pfd < 0) return -pfd;
  int r = op == 0 ? unlinkat(pfd, name, 0) : op == 1 ? mkdirat(pfd, name, 0755) : unlinkat(pfd, name, AT_REMOVEDIR);
  int err = errno;
  close(pfd);
  if (r && op == 0 && (err == EISDIR || err == EPERM)) {
    // Linux says EISDIR for unlink(2) of a directory; WASI wants that too
    struct stat st;
    int h = parent_beneath(dirfd, buf, &name);
    if (h >= 0) {
      int isdir = !fstatat(h, name, &st, AT_SYMLINK_NOFOLLOW) && S_ISDIR(st.st_mode);
      close(h);
      if (isdir) return W_ISDIR;
    }
  }
  return r ? werr(err) : W_SUCCESS;
}

static int32_t path_unlink_file(uint32_t fd, uint32_t path, uint32_t len) { return path_name_op(fd, path, len, 0); }
static int32_t path_create_directory(uint32_t fd, uint32_t path, uint32_t len) { return path_name_op(fd, path, len, 1); }
static int32_t path_remove_directory(uint32_t fd, uint32_t path, uint32_t len) { return path_name_op(fd, path, len, 2); }

static int32_t path_rename(uint32_t fd1, uint32_t p1, uint32_t l1, uint32_t fd2, uint32_t p2, uint32_t l2) {
  char a[4096], b[4096];
  int32_t e = cpath(p1, l1, a);
  if (!e) e = cpath(p2, l2, b);
  if (e) return e;
  const char *na, *nb;
  int pa = parent_beneath(fd1, a, &na);
  if (pa < 0) return -pa;
  int pb = parent_beneath(fd2, b, &nb);
  if (pb < 0) {
    close(pa);
    return -pb;
  }
  int r = renameat(pa, na, pb, nb);
  int err = errno;
  close(pa);
  close(pb);
  return r ? werr(err) : W_SUCCESS;
}

/** the directory's entries from the cookie on (the cookie is an entry's index), as WASI dirents */
static int32_t fd_readdir(uint32_t fd, uint32_t buf, uint32_t len, uint64_t cookie, uint32_t pused) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  if (!d->dir) return W_NOTDIR;
  uint8_t *out = mem(buf, len);
  if (!out) return W_FAULT;
  int h = openat(d->host, ".", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  if (h < 0) return werr(errno);
  DIR *dir = fdopendir(h);
  if (!dir) {
    close(h);
    return werr(errno);
  }
  uint32_t used = 0;
  uint64_t i = 0;
  for (struct dirent *e; used < len && (e = readdir(dir)); i++) {
    if (i < cookie) continue;
    uint8_t ent[24];
    uint64_t next = i + 1, ino = e->d_ino;
    uint32_t nl = (uint32_t)strlen(e->d_name);
    memset(ent, 0, sizeof ent);
    memcpy(ent, &next, 8);
    memcpy(ent + 8, &ino, 8);
    memcpy(ent + 16, &nl, 4);
    ent[20] = e->d_type == DT_DIR ? 3 : e->d_type == DT_REG ? 4 : e->d_type == DT_LNK ? 7 : e->d_type == DT_CHR ? 2 : e->d_type == DT_BLK ? 1 : 0;
    // the last entry may be cut off at the end of the buffer: the caller asks again from its cookie
    for (uint32_t k = 0; k < 24 + nl && used < len; k++) out[used++] = k < 24 ? ent[k] : (uint8_t)e->d_name[k - 24];
  }
  closedir(dir);
  return put32(pused, used) ? W_SUCCESS : W_FAULT;
}

static void proc_exit(uint32_t code) {
  write_profile();
  if (ctkc_host_exit) ctkc_host_exit((int)code);
  _exit((int)code);
}

static int32_t clock_time_get(uint32_t id, uint64_t precision, uint32_t p) {
  (void)precision;
  clockid_t c = id == 0 ? CLOCK_REALTIME : id == 1 ? CLOCK_MONOTONIC : id == 2 ? CLOCK_PROCESS_CPUTIME_ID : CLOCK_THREAD_CPUTIME_ID;
  struct timespec ts;
  if (id > 3) return W_INVAL;
  if (clock_gettime(c, &ts)) return W_INVAL;
  uint64_t ns = (uint64_t)ts.tv_sec * 1000000000u + (uint64_t)ts.tv_nsec;
  uint8_t *d = mem(p, 8);
  if (!d) return W_FAULT;
  memcpy(d, &ns, 8);
  return W_SUCCESS;
}

/** deterministic, as in the interpreter's host (src/run/wasi-host.ts): programs must not depend on it */
static int32_t random_get(uint32_t p, uint32_t len) {
  uint8_t *d = mem(p, len);
  if (!d) return W_FAULT;
  uint32_t x = 0x9e3779b9u;
  for (uint32_t i = 0; i < len; i++) {
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    d[i] = (uint8_t)x;
  }
  return W_SUCCESS;
}

static int32_t sched_yield_(void) { return W_SUCCESS; }

// ------------------------------------------------------------------ the rest of preview 1 (CTK-018: wasi-libc's
// nanosleep, sleep, poll and select use poll_oneoff, clock_getres clock_res_get, dup2 fd_renumber, …)
static int32_t clock_res_get(uint32_t id, uint32_t p) {
  clockid_t c = id == 0 ? CLOCK_REALTIME : id == 1 ? CLOCK_MONOTONIC : id == 2 ? CLOCK_PROCESS_CPUTIME_ID : CLOCK_THREAD_CPUTIME_ID;
  struct timespec ts;
  if (id > 3) return W_INVAL;
  if (clock_getres(c, &ts)) return W_INVAL;
  return put64(p, (uint64_t)ts.tv_sec * 1000000000u + (uint64_t)ts.tv_nsec) ? W_SUCCESS : W_FAULT;
}

/**
 * Subscriptions (48 bytes: userdata, tag, then a clock's id, timeout, precision, flags, or an fd) and events (32
 * bytes: userdata, error, type, nbytes, flags). A descriptor is always ready (its event comes at once, with 0 bytes
 * known); with none, the call sleeps until the earliest clock's time and reports that clock.
 */
static int32_t poll_oneoff(uint32_t in, uint32_t out, uint32_t n, uint32_t pnevents) {
  if (!n) return W_INVAL;
  uint8_t *subs = mem(in, (uint64_t)n * 48), *evs = mem(out, (uint64_t)n * 32);
  if (!subs || !evs) return W_FAULT;
  uint32_t ne = 0;
  for (uint32_t i = 0; i < n; i++) {
    uint8_t *s = subs + 48 * i, tag = s[8];
    if (tag != 1 && tag != 2) continue;
    uint32_t fd;
    memcpy(&fd, s + 16, 4);
    uint8_t *e = evs + 32 * ne++;
    memset(e, 0, 32);
    memcpy(e, s, 8);
    uint16_t err = getfd(fd) ? W_SUCCESS : W_BADF;
    memcpy(e + 8, &err, 2);
    e[10] = tag;
  }
  if (!ne) {
    int best = -1;
    struct timespec until = {0, 0};
    for (uint32_t i = 0; i < n; i++) {
      uint8_t *s = subs + 48 * i;
      if (s[8] != 0) continue;
      uint32_t id;
      uint64_t timeout;
      uint16_t flags;
      memcpy(&id, s + 16, 4);
      memcpy(&timeout, s + 24, 8);
      memcpy(&flags, s + 40, 2);
      if (id > 3) return W_INVAL;
      clockid_t c = id == 0 ? CLOCK_REALTIME : CLOCK_MONOTONIC;
      struct timespec now, t;
      clock_gettime(c, &now);
      uint64_t at = flags & 1 ? timeout : (uint64_t)now.tv_sec * 1000000000u + (uint64_t)now.tv_nsec + timeout;
      // as CLOCK_MONOTONIC's time, to sleep on one clock
      if (c == CLOCK_REALTIME) {
        struct timespec mono;
        clock_gettime(CLOCK_MONOTONIC, &mono);
        uint64_t nowns = (uint64_t)now.tv_sec * 1000000000u + (uint64_t)now.tv_nsec;
        at = (uint64_t)mono.tv_sec * 1000000000u + (uint64_t)mono.tv_nsec + (at > nowns ? at - nowns : 0);
      }
      t.tv_sec = (time_t)(at / 1000000000u);
      t.tv_nsec = (long)(at % 1000000000u);
      if (best < 0 || t.tv_sec < until.tv_sec || (t.tv_sec == until.tv_sec && t.tv_nsec < until.tv_nsec)) best = (int)i, until = t;
    }
    if (best < 0) return W_INVAL;
    while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &until, 0) == EINTR) {
    }
    uint8_t *e = evs;
    memset(e, 0, 32);
    memcpy(e, subs + 48 * best, 8);
    ne = 1;
  }
  return put32(pnevents, ne) ? W_SUCCESS : W_FAULT;
}

/** as wasmtime: any two open descriptors, the standard streams too (musl's freopen of stdout: dup3 onto 1) */
static int32_t fd_renumber(uint32_t from, uint32_t to) {
  wfd *a = getfd(from), *b = getfd(to);
  if (!a || !b) return W_BADF;
  if (from == to) return W_SUCCESS;
  if (!b->stdio) close(b->host); // the host's own standard streams stay open
  *b = *a;
  a->used = 0;
  return W_SUCCESS;
}

/** a file's descriptor (not a standard stream, not a directory): what wasmtime's fd_advise and fd_allocate take */
static wfd *getfile(uint32_t fd) {
  wfd *d = getfd(fd);
  return d && !d->stdio && !d->dir ? d : 0;
}

static int32_t fd_advise(uint32_t fd, uint64_t off, uint64_t len, uint32_t advice) {
  (void)off, (void)len;
  if (!getfile(fd)) return W_BADF;
  return advice > 5 ? W_INVAL : W_SUCCESS;
}

/** as wasmtime: not supported (posix_fallocate says ENOTSUP) */
static int32_t fd_allocate(uint32_t fd, uint64_t off, uint64_t len) {
  (void)off, (void)len;
  return getfile(fd) ? W_NOTSUP : W_BADF;
}

static int32_t fd_fdstat_set_rights(uint32_t fd, uint64_t base, uint64_t inheriting) {
  (void)base, (void)inheriting;
  return getfd(fd) ? W_SUCCESS : W_BADF;
}

/** atim, mtim and fst_flags (1 atim, 2 atim now, 4 mtim, 8 mtim now) as utimensat's two times */
static int set_times(struct timespec ts[2], uint64_t atim, uint64_t mtim, uint32_t flags) {
  if (((flags & 1) && (flags & 2)) || ((flags & 4) && (flags & 8))) return W_INVAL;
  ts[0] = flags & 2 ? (struct timespec){0, UTIME_NOW} : flags & 1 ? (struct timespec){(time_t)(atim / 1000000000u), (long)(atim % 1000000000u)} : (struct timespec){0, UTIME_OMIT};
  ts[1] = flags & 8 ? (struct timespec){0, UTIME_NOW} : flags & 4 ? (struct timespec){(time_t)(mtim / 1000000000u), (long)(mtim % 1000000000u)} : (struct timespec){0, UTIME_OMIT};
  return W_SUCCESS;
}

static int32_t fd_filestat_set_times(uint32_t fd, uint64_t atim, uint64_t mtim, uint32_t flags) {
  wfd *d = getfd(fd);
  if (!d) return W_BADF;
  struct timespec ts[2];
  int32_t e = set_times(ts, atim, mtim, flags);
  if (e) return e;
  return futimens(d->host, ts) ? werr(errno) : W_SUCCESS;
}

static int32_t path_filestat_set_times(uint32_t dirfd, uint32_t lookup, uint32_t path, uint32_t len, uint64_t atim, uint64_t mtim, uint32_t flags) {
  char buf[4096];
  int32_t e = cpath(path, len, buf);
  if (e) return e;
  struct timespec ts[2];
  if ((e = set_times(ts, atim, mtim, flags))) return e;
  if (lookup & 1) {
    // following links: the file openat2 finds beneath the directory, by its descriptor (an O_PATH descriptor's times
    // change through /proc/self/fd, which names exactly that file)
    wfd *d = getfd(dirfd);
    if (!d) return W_BADF;
    if (!d->dir) return W_NOTDIR;
    int h = open_beneath(d->host, buf, O_PATH, 0);
    if (h < 0) return werr(errno);
    char proc[64];
    snprintf(proc, sizeof proc, "/proc/self/fd/%d", h);
    int r = utimensat(AT_FDCWD, proc, ts, 0);
    int err = errno;
    close(h);
    return r ? werr(err) : W_SUCCESS;
  }
  const char *name;
  int pfd = parent_beneath(dirfd, buf, &name);
  if (pfd < 0) return -pfd;
  int r = utimensat(pfd, name, ts, AT_SYMLINK_NOFOLLOW);
  int err = errno;
  close(pfd);
  return r ? werr(err) : W_SUCCESS;
}

static int32_t path_link(uint32_t fd1, uint32_t lookup, uint32_t p1, uint32_t l1, uint32_t fd2, uint32_t p2, uint32_t l2) {
  if (lookup & 1) return W_INVAL; // as wasmtime: a link to what a link names is refused (linkat would follow it anywhere)
  char a[4096], b[4096];
  int32_t e = cpath(p1, l1, a);
  if (!e) e = cpath(p2, l2, b);
  if (e) return e;
  const char *na, *nb;
  int pa = parent_beneath(fd1, a, &na);
  if (pa < 0) return -pa;
  int pb = parent_beneath(fd2, b, &nb);
  if (pb < 0) {
    close(pa);
    return -pb;
  }
  int r = linkat(pa, na, pb, nb, 0);
  int err = errno;
  close(pa);
  close(pb);
  return r ? werr(err) : W_SUCCESS;
}

static int32_t path_readlink(uint32_t dirfd, uint32_t path, uint32_t len, uint32_t buf, uint32_t buflen, uint32_t pused) {
  char p[4096], target[4096];
  int32_t e = cpath(path, len, p);
  if (e) return e;
  uint8_t *d = mem(buf, buflen);
  if (!d) return W_FAULT;
  const char *name;
  int pfd = parent_beneath(dirfd, p, &name);
  if (pfd < 0) return -pfd;
  ssize_t n = readlinkat(pfd, name, target, sizeof target);
  int err = errno;
  close(pfd);
  if (n < 0) return werr(err);
  if ((uint32_t)n > buflen) n = buflen;
  memcpy(d, target, (size_t)n);
  return put32(pused, (uint32_t)n) ? W_SUCCESS : W_FAULT;
}

/**
 * a symbolic link: its name in its directory as the other name calls do; what it names is only ever followed beneath the
 * directory (open_beneath), and an absolute one is refused when it is made
 */
static int32_t path_symlink(uint32_t p1, uint32_t l1, uint32_t fd, uint32_t p2, uint32_t l2) {
  char target[4096], b[4096];
  int32_t e = cpath(p1, l1, target);
  if (!e) e = cpath(p2, l2, b);
  if (e) return e;
  if (target[0] == '/') return W_NOTCAPABLE;
  const char *name;
  int pfd = parent_beneath(fd, b, &name);
  if (pfd < 0) return -pfd;
  int r = symlinkat(target, pfd, name);
  int err = errno;
  close(pfd);
  return r ? werr(err) : W_SUCCESS;
}

/** no descriptor is a socket */
static int32_t sock_accept(uint32_t fd, uint32_t flags, uint32_t p) { (void)flags, (void)p; return getfd(fd) ? W_NOTSOCK : W_BADF; }
static int32_t sock_recv(uint32_t fd, uint32_t a, uint32_t b, uint32_t c, uint32_t d, uint32_t e) { (void)a, (void)b, (void)c, (void)d, (void)e; return getfd(fd) ? W_NOTSOCK : W_BADF; }
static int32_t sock_send(uint32_t fd, uint32_t a, uint32_t b, uint32_t c, uint32_t d) { (void)a, (void)b, (void)c, (void)d; return getfd(fd) ? W_NOTSOCK : W_BADF; }
static int32_t sock_shutdown(uint32_t fd, uint32_t how) { (void)how; return getfd(fd) ? W_NOTSOCK : W_BADF; }

// ------------------------------------------------------------------ the module wasi_snapshot_preview1
static const uint8_t I32 = CTKW_I32, F64 = CTKW_F64;
static const uint8_t P_I[] = {CTKW_I32}, P_II[] = {CTKW_I32, CTKW_I32}, P_III[] = {CTKW_I32, CTKW_I32, CTKW_I32},
                     P_IIII[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32}, P_IIIII[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32},
                     P_IIIIII[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32},
                     P_ILII[] = {CTKW_I32, CTKW_I64, CTKW_I32, CTKW_I32}, P_ILI[] = {CTKW_I32, CTKW_I64, CTKW_I32},
                     P_IL[] = {CTKW_I32, CTKW_I64}, P_IIILI[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I64, CTKW_I32},
                     P_OPEN[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I64, CTKW_I64, CTKW_I32, CTKW_I32},
                     P_ILLI[] = {CTKW_I32, CTKW_I64, CTKW_I64, CTKW_I32},
                     P_ILL[] = {CTKW_I32, CTKW_I64, CTKW_I64}, P_IIIILLI[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I64, CTKW_I64, CTKW_I32},
                     P_IIIIIII[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32},
                     NONE[] = {0};

typedef struct {
  const char *name;
  void *code;
  ctkw_type type;
  ctkw_func func;
} host_func;

static host_func wasi[] = {
    {"args_sizes_get", (void *)args_sizes_get, {2, 1, P_II, &I32}},
    {"args_get", (void *)args_get, {2, 1, P_II, &I32}},
    {"environ_sizes_get", (void *)environ_sizes_get, {2, 1, P_II, &I32}},
    {"environ_get", (void *)environ_get, {2, 1, P_II, &I32}},
    {"fd_write", (void *)fd_write, {4, 1, P_IIII, &I32}},
    {"fd_read", (void *)fd_read, {4, 1, P_IIII, &I32}},
    {"fd_pwrite", (void *)fd_pwrite, {5, 1, P_IIILI, &I32}},
    {"fd_pread", (void *)fd_pread, {5, 1, P_IIILI, &I32}},
    {"fd_close", (void *)fd_close, {1, 1, &I32, &I32}},
    {"fd_seek", (void *)fd_seek, {4, 1, P_ILII, &I32}},
    {"fd_tell", (void *)fd_tell, {2, 1, P_II, &I32}},
    {"fd_fdstat_get", (void *)fd_fdstat_get, {2, 1, P_II, &I32}},
    {"fd_fdstat_set_flags", (void *)fd_fdstat_set_flags, {2, 1, P_II, &I32}},
    {"fd_filestat_get", (void *)fd_filestat_get, {2, 1, P_II, &I32}},
    {"fd_filestat_set_size", (void *)fd_filestat_set_size, {2, 1, P_IL, &I32}},
    {"fd_sync", (void *)fd_sync, {1, 1, P_I, &I32}},
    {"fd_datasync", (void *)fd_sync, {1, 1, P_I, &I32}},
    {"fd_prestat_get", (void *)fd_prestat_get, {2, 1, P_II, &I32}},
    {"fd_prestat_dir_name", (void *)fd_prestat_dir_name, {3, 1, P_III, &I32}},
    {"fd_readdir", (void *)fd_readdir, {5, 1, P_IIILI, &I32}},
    {"path_open", (void *)path_open, {9, 1, P_OPEN, &I32}},
    {"path_filestat_get", (void *)path_filestat_get, {5, 1, P_IIIII, &I32}},
    {"path_unlink_file", (void *)path_unlink_file, {3, 1, P_III, &I32}},
    {"path_create_directory", (void *)path_create_directory, {3, 1, P_III, &I32}},
    {"path_remove_directory", (void *)path_remove_directory, {3, 1, P_III, &I32}},
    {"path_rename", (void *)path_rename, {6, 1, P_IIIIII, &I32}},
    {"proc_exit", (void *)proc_exit, {1, 0, &I32, NONE}},
    {"clock_time_get", (void *)clock_time_get, {3, 1, P_ILI, &I32}},
    {"random_get", (void *)random_get, {2, 1, P_II, &I32}},
    {"sched_yield", (void *)sched_yield_, {0, 1, NONE, &I32}},
    {"clock_res_get", (void *)clock_res_get, {2, 1, P_II, &I32}},
    {"poll_oneoff", (void *)poll_oneoff, {4, 1, P_IIII, &I32}},
    {"fd_renumber", (void *)fd_renumber, {2, 1, P_II, &I32}},
    {"fd_advise", (void *)fd_advise, {4, 1, P_ILLI, &I32}},
    {"fd_allocate", (void *)fd_allocate, {3, 1, P_ILL, &I32}},
    {"fd_fdstat_set_rights", (void *)fd_fdstat_set_rights, {3, 1, P_ILL, &I32}},
    {"fd_filestat_set_times", (void *)fd_filestat_set_times, {4, 1, P_ILLI, &I32}},
    {"path_filestat_set_times", (void *)path_filestat_set_times, {7, 1, P_IIIILLI, &I32}},
    {"path_link", (void *)path_link, {7, 1, P_IIIIIII, &I32}},
    {"path_readlink", (void *)path_readlink, {6, 1, P_IIIIII, &I32}},
    {"path_symlink", (void *)path_symlink, {5, 1, P_IIIII, &I32}},
    {"sock_accept", (void *)sock_accept, {3, 1, P_III, &I32}},
    {"sock_recv", (void *)sock_recv, {6, 1, P_IIIIII, &I32}},
    {"sock_send", (void *)sock_send, {5, 1, P_IIIII, &I32}},
    {"sock_shutdown", (void *)sock_shutdown, {2, 1, P_II, &I32}},
};

static host_func profile[] = {
    {"clock", (void *)profile_clock, {0, 1, NONE, &F64}},
};

static ctkw_func *lookup(const ctkw_import *im) {
  static const char W[] = "wasi_snapshot_preview1", P[] = "ctk_profile";
  if (ctkc_host_lookup) {
    ctkw_func *f = ctkc_host_lookup(im);
    if (f) return f;
  }
  if (im->kind == CTKW_FUNC && im->module_len == sizeof P - 1 && !memcmp(im->module, P, sizeof P - 1) && im->name_len == 5 && !memcmp(im->name, "clock", 5))
    return &profile[0].func;
  if (im->kind != CTKW_FUNC || im->module_len != sizeof W - 1 || memcmp(im->module, W, sizeof W - 1)) return 0;
  for (size_t i = 0; i < sizeof wasi / sizeof *wasi; i++) {
    host_func *h = &wasi[i];
    if (im->name_len == strlen(h->name) && !memcmp(im->name, h->name, im->name_len)) return &h->func;
  }
  return 0;
}

static int usage(const char *self) {
  fprintf(stderr, "usage: %s [--dir DIR] [--env NAME=VALUE]... [--profile-out FILE ADDR BYTES] MODULE.so ARGV0 [ARG...]\n", self);
  return 2;
}

int main(int argc, char **argv) {
  const char *dir = 0;
  int a = 1;
  env = calloc((size_t)argc, sizeof *env);
  for (; a < argc && !strncmp(argv[a], "--", 2); a++) {
    if (!strcmp(argv[a], "--dir") && a + 1 < argc) dir = argv[++a];
    else if (!strcmp(argv[a], "--env") && a + 1 < argc) env[nenv++] = argv[++a];
    else if (!strcmp(argv[a], "--profile-out") && a + 3 < argc) {
      profile_out = argv[++a];
      profile_addr = (uint32_t)strtoul(argv[++a], 0, 0);
      profile_bytes = (uint32_t)strtoul(argv[++a], 0, 0);
    } else return usage(argv[0]);
  }
  if (argc - a < 2) return usage(argv[0]);
  nargs = argc - a - 1;
  args = argv + a + 1;
  for (int i = 0; i <= 2; i++) fds[i] = (wfd){1, i, 0, 0, i == 0, i != 0, 0, 1};
  if (dir) {
    int h = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (h < 0) {
      fprintf(stderr, "ctkc-wasi: %s: %s\n", dir, strerror(errno));
      return 2;
    }
    fds[3] = (wfd){1, h, 1, 1, 1, 0, 0, 0};
  }
  for (size_t i = 0; i < sizeof wasi / sizeof *wasi; i++) {
    host_func *h = &wasi[i];
    h->func.code = h->code;
    h->func.type = &h->type;
    h->func.typeid = ctkw_type_id(&h->type);
  }
  profile[0].func.code = profile[0].code;
  profile[0].func.type = &profile[0].type;
  profile[0].func.typeid = ctkw_type_id(&profile[0].type);
  void *so = dlopen(argv[a], RTLD_NOW | RTLD_LOCAL);
  if (!so) {
    fprintf(stderr, "ctkc-wasi: dlopen: %s\n", dlerror());
    return 2;
  }
  const ctkw_module *m = dlsym(so, "ctkw_module_desc");
  if (!m) {
    fprintf(stderr, "ctkc-wasi: no ctkw_module_desc in %s\n", argv[a]);
    return 2;
  }
  ctkw_extern *imports = calloc(m->nimports + 1, sizeof *imports);
  for (uint64_t i = 0; i < m->nimports; i++) {
    ctkw_func *f = lookup(&m->imports[i]);
    if (!f) {
      fprintf(stderr, "ctkc-wasi: unknown import %.*s.%.*s\n", (int)m->imports[i].module_len, m->imports[i].module,
              (int)m->imports[i].name_len, m->imports[i].name);
      return 2;
    }
    imports[i].kind = CTKW_FUNC;
    imports[i].ptr = f;
  }
  char err[512];
  int r = ctkw_instantiate(m, imports, &inst, err, sizeof err);
  free(imports);
  if (r != CTKW_OK) {
    fprintf(stderr, "ctkc-wasi: instantiation failed: %s\n", err);
    return r == CTKW_TRAPPED ? 134 : 2;
  }
  ctkw_extern start;
  if (!ctkw_export(inst, "_start", 6, &start) || start.kind != CTKW_FUNC) {
    fprintf(stderr, "ctkc-wasi: the module exports no function _start\n");
    return 2;
  }
  uint64_t slots[1] = {0};
  int code = ctkw_call(start.ptr, slots);
  write_profile();
  if (code == CTKW_UNCAUGHT) {
    fprintf(stderr, "uncaught WebAssembly exception\n");
    return 134;
  }
  if (code) {
    fprintf(stderr, "wasm trap: %s\n", ctkw_trap_message(code));
    return 134;
  }
  return 0; // _start returned without proc_exit: as wasmtime does, exit 0
}

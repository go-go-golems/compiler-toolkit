/* vfs.c — our SQLite OS layer for a WASI command (SQLITE_OS_OTHER=1): a VFS named "ctk" over the POSIX file calls of
   ctk-c's C library (open, pread, pwrite, ftruncate, fsync, fstat, unlink, access), which go to WASI's preopened
   directory. One process, no threads, no shared memory: locks always succeed (there is nobody to lock against), WAL
   is not offered (iVersion 2, no xShm*), and there is no extension loading. Randomness is a fixed sequence, so that
   ctk-c's build and the reference build make the same choices (temporary names, random() in SQL).

   Written for CTK-011 (rung 5); not SQLite's code. The same file goes into the ctk-c build and the clang reference. */
#include "sqlite3.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

typedef struct CtkFile {
  sqlite3_file base;
  int fd;
  int deleteOnClose;
  char path[512];
} CtkFile;

static int ctkClose(sqlite3_file *f) {
  CtkFile *p = (CtkFile *)f;
  if (p->fd >= 0) close(p->fd);
  p->fd = -1;
  if (p->deleteOnClose) unlink(p->path);
  return SQLITE_OK;
}

static int ctkRead(sqlite3_file *f, void *buf, int n, sqlite3_int64 off) {
  CtkFile *p = (CtkFile *)f;
  int got = 0;
  while (got < n) {
    ssize_t r = pread(p->fd, (char *)buf + got, (size_t)(n - got), (off_t)(off + got));
    if (r < 0) {
      if (errno == EINTR) continue;
      return SQLITE_IOERR_READ;
    }
    if (r == 0) break;
    got += (int)r;
  }
  if (got < n) {
    memset((char *)buf + got, 0, (size_t)(n - got)); /* SQLite requires the rest zeroed on a short read */
    return SQLITE_IOERR_SHORT_READ;
  }
  return SQLITE_OK;
}

static int ctkWrite(sqlite3_file *f, const void *buf, int n, sqlite3_int64 off) {
  CtkFile *p = (CtkFile *)f;
  int put = 0;
  while (put < n) {
    ssize_t r = pwrite(p->fd, (const char *)buf + put, (size_t)(n - put), (off_t)(off + put));
    if (r < 0) {
      if (errno == EINTR) continue;
      return errno == ENOSPC ? SQLITE_FULL : SQLITE_IOERR_WRITE;
    }
    if (r == 0) return SQLITE_IOERR_WRITE;
    put += (int)r;
  }
  return SQLITE_OK;
}

static int ctkTruncate(sqlite3_file *f, sqlite3_int64 size) {
  return ftruncate(((CtkFile *)f)->fd, (off_t)size) ? SQLITE_IOERR_TRUNCATE : SQLITE_OK;
}

static int ctkSync(sqlite3_file *f, int flags) {
  (void)flags;
  return fsync(((CtkFile *)f)->fd) ? SQLITE_IOERR_FSYNC : SQLITE_OK;
}

static int ctkFileSize(sqlite3_file *f, sqlite3_int64 *size) {
  struct stat st;
  if (fstat(((CtkFile *)f)->fd, &st)) return SQLITE_IOERR_FSTAT;
  *size = (sqlite3_int64)st.st_size;
  return SQLITE_OK;
}

/* one process, one connection at a time per file: every lock is granted */
static int ctkLock(sqlite3_file *f, int level) {
  (void)f, (void)level;
  return SQLITE_OK;
}
static int ctkUnlock(sqlite3_file *f, int level) {
  (void)f, (void)level;
  return SQLITE_OK;
}
static int ctkCheckReservedLock(sqlite3_file *f, int *out) {
  (void)f;
  *out = 0;
  return SQLITE_OK;
}
static int ctkFileControl(sqlite3_file *f, int op, void *arg) {
  (void)f, (void)op, (void)arg;
  return SQLITE_NOTFOUND;
}
static int ctkSectorSize(sqlite3_file *f) {
  (void)f;
  return 512;
}
static int ctkDeviceCharacteristics(sqlite3_file *f) {
  (void)f;
  return 0;
}

static const sqlite3_io_methods ctkIo = {
  1, ctkClose, ctkRead, ctkWrite, ctkTruncate, ctkSync, ctkFileSize, ctkLock, ctkUnlock, ctkCheckReservedLock,
  ctkFileControl, ctkSectorSize, ctkDeviceCharacteristics,
};

static int tmpCounter;

static int ctkOpen(sqlite3_vfs *vfs, const char *name, sqlite3_file *f, int flags, int *outFlags) {
  CtkFile *p = (CtkFile *)f;
  (void)vfs;
  memset(p, 0, sizeof *p);
  p->fd = -1;
  if (name) {
    if (strlen(name) >= sizeof p->path) return SQLITE_CANTOPEN;
    strcpy(p->path, name);
  } else {
    /* a temporary file: a name of our own in the current directory, deleted when closed */
    snprintf(p->path, sizeof p->path, ".sqlite-tmp-%d", ++tmpCounter);
    flags |= SQLITE_OPEN_CREATE | SQLITE_OPEN_DELETEONCLOSE | SQLITE_OPEN_READWRITE;
  }
  int o = (flags & SQLITE_OPEN_READWRITE) ? O_RDWR : O_RDONLY;
  if (flags & SQLITE_OPEN_CREATE) o |= O_CREAT;
  if (flags & SQLITE_OPEN_EXCLUSIVE) o |= O_EXCL;
  int fd = open(p->path, o, 0644);
  if (fd < 0 && (flags & SQLITE_OPEN_READWRITE) && errno != ENOENT) {
    /* a read-only file opened for writing: SQLite falls back to reading */
    fd = open(p->path, O_RDONLY);
    if (fd >= 0) flags = (flags & ~(SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE)) | SQLITE_OPEN_READONLY;
  }
  if (fd < 0) return SQLITE_CANTOPEN;
  p->fd = fd;
  p->deleteOnClose = (flags & SQLITE_OPEN_DELETEONCLOSE) != 0;
  p->base.pMethods = &ctkIo;
  if (outFlags) *outFlags = flags;
  return SQLITE_OK;
}

static int ctkDelete(sqlite3_vfs *vfs, const char *name, int syncDir) {
  (void)vfs, (void)syncDir;
  if (unlink(name) == 0) return SQLITE_OK;
  return errno == ENOENT ? SQLITE_IOERR_DELETE_NOENT : SQLITE_IOERR_DELETE;
}

static int ctkAccess(sqlite3_vfs *vfs, const char *name, int what, int *out) {
  (void)vfs;
  if (what == SQLITE_ACCESS_EXISTS) {
    struct stat st;
    /* an empty file counts as absent, as in SQLite's unix VFS (a journal truncated to nothing) */
    *out = stat(name, &st) == 0 && st.st_size > 0;
  } else {
    *out = access(name, what == SQLITE_ACCESS_READWRITE ? (R_OK | W_OK) : R_OK) == 0;
  }
  return SQLITE_OK;
}

/* the working directory is "/" */
/* a relative name under the current directory ("/" under WASI; the real one when this VFS is built natively) */
static int ctkFullPathname(sqlite3_vfs *vfs, const char *name, int n, char *out) {
  (void)vfs;
  char cwd[512];
  if (name[0] == '/') cwd[0] = 0;
  else if (!getcwd(cwd, sizeof cwd)) return SQLITE_CANTOPEN;
  size_t c = strlen(cwd);
  const char *sep = c && cwd[c - 1] == '/' ? "" : "/";
  if (!cwd[0]) sep = "";
  if ((int)(c + strlen(sep) + strlen(name)) + 1 > n) return SQLITE_CANTOPEN;
  snprintf(out, (size_t)n, "%s%s%s", cwd, sep, name);
  return SQLITE_OK;
}

/* a fixed sequence (xorshift32 from a constant): the same in every build and on every engine */
static unsigned rngState = 0x2545f491u;
static int ctkRandomness(sqlite3_vfs *vfs, int n, char *out) {
  (void)vfs;
  for (int i = 0; i < n; i++) {
    rngState ^= rngState << 13;
    rngState ^= rngState >> 17;
    rngState ^= rngState << 5;
    out[i] = (char)rngState;
  }
  return n;
}

static int ctkSleep(sqlite3_vfs *vfs, int us) {
  (void)vfs;
  usleep((useconds_t)us);
  return us;
}

/* Julian day number in milliseconds, from the realtime clock */
static int ctkCurrentTimeInt64(sqlite3_vfs *vfs, sqlite3_int64 *t) {
  (void)vfs;
  struct timespec ts;
  timespec_get(&ts, TIME_UTC);
  *t = (sqlite3_int64)24405875 * (sqlite3_int64)8640000 + (sqlite3_int64)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
  return SQLITE_OK;
}
static int ctkCurrentTime(sqlite3_vfs *vfs, double *t) {
  sqlite3_int64 ms;
  ctkCurrentTimeInt64(vfs, &ms);
  *t = ms / 86400000.0;
  return SQLITE_OK;
}
static int ctkGetLastError(sqlite3_vfs *vfs, int n, char *out) {
  (void)vfs;
  if (n > 0) out[0] = 0;
  return errno;
}

static sqlite3_vfs ctkVfs = {
  2,                /* iVersion: xCurrentTimeInt64, no system-call overrides */
  sizeof(CtkFile),  /* szOsFile */
  512,              /* mxPathname */
  0,                /* pNext */
  "ctk",            /* zName */
  0,                /* pAppData */
  ctkOpen, ctkDelete, ctkAccess, ctkFullPathname,
  0, 0, 0, 0,       /* no extension loading */
  ctkRandomness, ctkSleep, ctkCurrentTime, ctkGetLastError, ctkCurrentTimeInt64,
};

int sqlite3_os_init(void) { return sqlite3_vfs_register(&ctkVfs, 1); }
int sqlite3_os_end(void) { return SQLITE_OK; }

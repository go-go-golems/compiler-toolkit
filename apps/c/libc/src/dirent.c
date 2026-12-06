/* dirent.c — opendir, readdir and closedir on WASI's fd_readdir (CTK-011, for QuickJS's os.readdir). fd_readdir fills
   a buffer with entries (a 24-byte header: next cookie u64, inode u64, name length u32, type u8; then the name, not
   terminated); an entry cut off at the end of the buffer is read again from its cookie. */
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "__libc.h"

#define BUFSIZE 4096
struct __ctk_dir {
  int fd;
  uint64_t cookie; /* where the buffer's contents start */
  size_t pos, len;  /* the next entry in buf, and the bytes in it */
  int end;          /* fd_readdir gave less than a full buffer: nothing after `len` */
  struct dirent ent;
  unsigned char buf[BUFSIZE];
};

DIR *fdopendir(int fd) {
  DIR *d = calloc(1, sizeof(DIR));
  if (!d) {
    errno = ENOMEM;
    return 0;
  }
  d->fd = fd;
  return d;
}

DIR *opendir(const char *path) {
  int fd = open(path, O_RDONLY | O_DIRECTORY);
  if (fd < 0) return 0;
  DIR *d = fdopendir(fd);
  if (!d) close(fd);
  return d;
}

static int fill(DIR *d) {
  size_t used = 0;
  int e = __wasi_fd_readdir(d->fd, d->buf, BUFSIZE, d->cookie, &used);
  if (e) {
    errno = e;
    return -1;
  }
  d->pos = 0;
  d->len = used;
  d->end = used < BUFSIZE;
  return 0;
}

static uint64_t u64(const unsigned char *p) {
  uint64_t v;
  memcpy(&v, p, 8);
  return v;
}

struct dirent *readdir(DIR *d) {
  for (;;) {
    size_t left = d->len - d->pos;
    if (left >= 24) {
      const unsigned char *h = d->buf + d->pos;
      uint32_t namelen;
      memcpy(&namelen, h + 16, 4);
      if (left - 24 >= namelen) {
        static const unsigned char types[8] = {DT_UNKNOWN, DT_BLK, DT_CHR, DT_DIR, DT_REG, DT_SOCK, DT_SOCK, DT_LNK};
        size_t n = namelen < 255 ? namelen : 255;
        d->ent.d_ino = u64(h + 8);
        d->ent.d_type = h[20] < 8 ? types[h[20]] : DT_UNKNOWN;
        memcpy(d->ent.d_name, h + 24, n);
        d->ent.d_name[n] = 0;
        d->cookie = u64(h); /* the next entry's cookie */
        d->pos += 24 + namelen;
        return &d->ent;
      }
    }
    /* no whole entry left in the buffer */
    if (d->end) return 0;
    if (d->pos == 0 && d->len == BUFSIZE) {
      errno = ENAMETOOLONG; /* one entry larger than the buffer */
      return 0;
    }
    if (fill(d) < 0) return 0; /* from the entry after the last one returned */
  }
}

void rewinddir(DIR *d) {
  d->cookie = 0;
  d->pos = d->len = 0;
  d->end = 0;
}

int closedir(DIR *d) {
  int r = close(d->fd);
  free(d);
  return r;
}

int dirfd(DIR *d) { return d->fd; }

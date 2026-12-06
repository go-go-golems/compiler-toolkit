/* stdio.c — streams on WASI file descriptors and the unformatted I/O functions. stdout is line-buffered, stderr
   unbuffered, stdin buffered (reading it flushes stdout first); a file fopen opens is fully buffered.
   Files (CTK-011): fopen opens a path through the directories the host preopens (fd.c), so files are the host's:
   ctk-c's interpreter and RV32 emulator give an in-memory file system (src/wasi.ts), the native host and wazero a
   directory the program cannot leave. Without a preopened directory, fopen fails with ENOENT.
   A stream's buffer holds input or output, never both: writing drops buffered input (seeking back over it), reading
   flushes output, as C asks a program to do with fflush or fseek between the two on an update stream. */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "__libc.h"

/* the buffer of a file fopen opens */
#define FILE_BUFSIZ 4096

static unsigned char inbuf[BUFSIZ], outbuf[BUFSIZ];
static struct __ctk_file files[3] = {
    {0, _IOFBF, __F_READ, -1, inbuf, BUFSIZ, 0, 0, 0},
    {1, _IOLBF, __F_WRITE, -1, outbuf, BUFSIZ, 0, 0, 0},
    {2, _IONBF, __F_WRITE, -1, 0, 0, 0, 0, 0},
};
FILE *const stdin = &files[0];
FILE *const stdout = &files[1];
FILE *const stderr = &files[2];
/* the streams fopen made that are open */
static FILE *open_files;

static int is_std(FILE *f) { return f >= files && f < files + 3; }

static int write_all(int fd, const unsigned char *p, size_t n) {
  while (n) {
    long done = __ctk_write(fd, p, n);
    if (done <= 0) return -1;
    p += done;
    n -= (size_t)done;
  }
  return 0;
}

int __ctk_flush(FILE *f) {
  if (f->flags & __F_OUT) {
    size_t n = f->pos;
    f->pos = 0;
    f->flags &= ~__F_OUT;
    if (n && write_all(f->fd, f->buf, n)) {
      f->flags |= __F_ERR;
      return EOF;
    }
  }
  return 0;
}

void __ctk_flush_all(void) {
  for (FILE *f = open_files; f; f = f->next) __ctk_flush(f);
  __ctk_flush(stdout);
  __ctk_flush(stderr);
}

/* Moving a descriptor back over input read ahead needs fd_seek. Only the functions that open streams (fopen, fdopen,
   freopen, tmpfile) set this pointer, so a program that only prints (or reads stdin) imports no fd_seek: the ESP32-P4
   firmware's WASI has none. fflush(stdin) in such a program drops the input without moving the descriptor. */
static void (*seek_back)(int fd, long long back);
static void seek_back_fd(int fd, long long back) { __ctk_lseek(fd, -back, SEEK_CUR); }

/* forget buffered input and a pushed-back character, moving the descriptor back to where the program has read */
static void drop_input(FILE *f) {
  long long back = (f->flags & __F_IN ? (long long)(f->len - f->pos) : 0) + (f->unget >= 0);
  if (back && seek_back) seek_back(f->fd, back); /* fails on a pipe: the input is lost, as it was going to be */
  f->pos = f->len = 0;
  f->flags &= ~__F_IN;
  f->unget = -1;
}

/* write n bytes to f through its buffer; returns how many were written */
static size_t put(FILE *f, const unsigned char *s, size_t n) {
  if (!(f->flags & __F_WRITE)) {
    f->flags |= __F_ERR;
    errno = EBADF;
    return 0;
  }
  if (f->flags & __F_IN || f->unget >= 0) drop_input(f);
  if (f->mode == _IONBF || !f->buf || n >= f->size) {
    if (__ctk_flush(f) || write_all(f->fd, s, n)) {
      f->flags |= __F_ERR;
      return 0;
    }
    return n;
  }
  if (f->pos + n > f->size && __ctk_flush(f)) return 0;
  memcpy(f->buf + f->pos, s, n);
  f->pos += n;
  f->flags |= __F_OUT;
  if (f->mode == _IOLBF && memchr(s, '\n', n) && __ctk_flush(f)) return 0;
  return n;
}

size_t fwrite(const void *restrict p, size_t size, size_t n, FILE *restrict f) {
  if (!size || !n) return 0;
  return put(f, p, size * n) / size;
}

int fputc(int c, FILE *f) {
  unsigned char b = (unsigned char)c;
  return put(f, &b, 1) ? b : EOF;
}
int putc(int c, FILE *f) { return fputc(c, f); }
int putchar(int c) { return fputc(c, stdout); }

int fputs(const char *restrict s, FILE *restrict f) {
  size_t n = strlen(s);
  return put(f, (const unsigned char *)s, n) == n ? 0 : EOF;
}

int puts(const char *s) {
  if (fputs(s, stdout)) return EOF;
  return fputc('\n', stdout) == EOF ? EOF : 0;
}

/* refill f's buffer; 0, or EOF at the end or on an error */
static int fill(FILE *f) {
  if (f == stdin) __ctk_flush(stdout);
  if (__ctk_flush(f)) return EOF;
  if (!f->buf) { /* an unbuffered input stream reads a byte at a time */
    f->buf = &f->one;
    f->size = 1;
  }
  f->pos = f->len = 0;
  f->flags &= ~__F_IN;
  long got = __ctk_read(f->fd, f->buf, f->mode == _IONBF ? 1 : f->size);
  if (got < 0) {
    f->flags |= __F_ERR;
    return EOF;
  }
  if (!got) {
    f->flags |= __F_EOF;
    return EOF;
  }
  f->len = (size_t)got;
  f->flags |= __F_IN;
  return 0;
}

static int readable(FILE *f) {
  if (f->flags & __F_READ) return 1;
  f->flags |= __F_ERR;
  errno = EBADF;
  return 0;
}

int fgetc(FILE *f) {
  if (f->unget >= 0) {
    int c = f->unget;
    f->unget = -1;
    return c;
  }
  if (!readable(f)) return EOF;
  if (!(f->flags & __F_IN) || f->pos >= f->len) {
    if (fill(f)) return EOF;
  }
  return f->buf[f->pos++];
}
int getc(FILE *f) { return fgetc(f); }
int getchar(void) { return fgetc(stdin); }

int ungetc(int c, FILE *f) {
  if (c == EOF || f->unget >= 0) return EOF;
  f->unget = (unsigned char)c;
  f->flags &= ~__F_EOF;
  return (unsigned char)c;
}

char *fgets(char *restrict s, int n, FILE *restrict f) {
  if (n <= 0) return 0;
  int i = 0;
  while (i < n - 1) {
    int c = fgetc(f);
    if (c == EOF) break;
    s[i++] = (char)c;
    if (c == '\n') break;
  }
  if (!i) return 0;
  s[i] = 0;
  return s;
}

size_t fread(void *restrict p, size_t size, size_t n, FILE *restrict f) {
  if (!size || !n) return 0;
  unsigned char *d = p;
  size_t want = size * n, got = 0;
  if (f->unget >= 0) {
    d[got++] = (unsigned char)f->unget;
    f->unget = -1;
  }
  if (got < want && !readable(f)) return got / size;
  while (got < want) {
    if (f->flags & __F_IN && f->pos < f->len) {
      size_t k = f->len - f->pos < want - got ? f->len - f->pos : want - got;
      memcpy(d + got, f->buf + f->pos, k);
      f->pos += k;
      got += k;
    } else if (fill(f))
      break;
  }
  return got / size;
}

/* POSIX getdelim and getline: a line (up to delim, included) in a buffer that grows; its length, or -1 at the end */
long getdelim(char **restrict line, size_t *restrict cap, int delim, FILE *restrict f) {
  if (!line || !cap) {
    errno = EINVAL;
    return -1;
  }
  size_t n = 0;
  for (;;) {
    int c = fgetc(f);
    if (c == EOF && !n) return -1;
    if (n + 2 > *cap || !*line) {
      size_t m = *cap && *line ? *cap * 2 : 128;
      while (m < n + 2) m *= 2;
      char *b = realloc(*line, m);
      if (!b) {
        errno = ENOMEM;
        f->flags |= __F_ERR;
        return -1;
      }
      *line = b;
      *cap = m;
    }
    if (c == EOF) break;
    (*line)[n++] = (char)c;
    if (c == delim) break;
  }
  (*line)[n] = 0;
  return (long)n;
}
long getline(char **restrict line, size_t *restrict cap, FILE *restrict f) { return getdelim(line, cap, '\n', f); }

int fflush(FILE *f) {
  if (!f) {
    __ctk_flush_all();
    return 0;
  }
  if (f->flags & __F_IN) {
    drop_input(f);
    return 0;
  }
  return __ctk_flush(f);
}

int setvbuf(FILE *restrict f, char *restrict buf, int mode, size_t size) {
  if (mode != _IOFBF && mode != _IOLBF && mode != _IONBF) return -1;
  __ctk_flush(f);
  f->mode = mode;
  if (buf && size) {
    if (f->flags & __F_OWNBUF) free(f->buf);
    f->flags &= ~__F_OWNBUF;
    f->buf = (unsigned char *)buf;
    f->size = size;
  }
  if (mode != _IONBF && !f->buf) f->mode = _IONBF;
  return 0;
}
void setbuf(FILE *restrict f, char *restrict buf) { setvbuf(f, buf, buf ? _IOFBF : _IONBF, BUFSIZ); }

/* fopen's mode as open's flags and the stream's: "r", "w", "a", each with an optional "+", "b", and "x" (after "w"
   or "a": fail when the file exists); -1 for another mode */
static int mode_flags(const char *mode, int *sflags) {
  int flags;
  switch (mode[0]) {
  case 'r': flags = O_RDONLY; break;
  case 'w': flags = O_WRONLY | O_CREAT | O_TRUNC; break;
  case 'a': flags = O_WRONLY | O_CREAT | O_APPEND; break;
  default: errno = EINVAL; return -1;
  }
  int plus = strchr(mode, '+') != 0;
  if (plus) flags = (flags & ~O_ACCMODE) | O_RDWR;
  if (strchr(mode, 'x')) flags |= O_EXCL;
  *sflags = (mode[0] == 'r' || plus ? __F_READ : 0) | (mode[0] != 'r' || plus ? __F_WRITE : 0) | (mode[0] == 'a' ? __F_APPEND : 0);
  return flags;
}

static FILE *new_stream(int fd, int sflags) {
  FILE *f = calloc(1, sizeof *f);
  unsigned char *b = malloc(FILE_BUFSIZ);
  if (!f || !b) {
    free(f);
    free(b);
    errno = ENOMEM;
    return 0;
  }
  f->fd = fd;
  f->mode = _IOFBF;
  f->flags = sflags | __F_OWNBUF;
  f->unget = -1;
  f->buf = b;
  f->size = FILE_BUFSIZ;
  f->next = open_files;
  open_files = f;
  seek_back = seek_back_fd;
  return f;
}

FILE *fopen(const char *restrict path, const char *restrict mode) {
  int sflags, flags = mode_flags(mode, &sflags);
  if (flags < 0) return 0;
  int fd = __ctk_open(path, flags, 0666);
  if (fd < 0) return 0;
  FILE *f = new_stream(fd, sflags);
  if (!f) __ctk_close(fd);
  return f;
}

FILE *fdopen(int fd, const char *mode) {
  int sflags;
  if (mode_flags(mode, &sflags) < 0) return 0;
  /* "a": every write goes to the end, whatever the descriptor was opened with (glibc and musl set O_APPEND too) */
  if (sflags & __F_APPEND) {
    int fl = fcntl(fd, F_GETFL);
    if (fl < 0 || (!(fl & O_APPEND) && fcntl(fd, F_SETFL, fl | O_APPEND) < 0)) return 0;
  }
  return new_stream(fd, sflags);
}

static void unlist(FILE *f) {
  for (FILE **l = &open_files; *l; l = &(*l)->next)
    if (*l == f) {
      *l = f->next;
      break;
    }
}

int fclose(FILE *f) {
  int r = __ctk_flush(f);
  if (__ctk_close(f->fd)) r = EOF; /* the hosts keep their own fds 0-2 open */
  if (f->flags & __F_OWNBUF) free(f->buf);
  if (is_std(f)) {
    /* a standard stream is a static object: it is closed, not freed (gcc torture printf-2) */
    f->flags = 0;
    f->buf = 0;
    f->size = f->pos = f->len = 0;
    f->unget = -1;
  } else {
    unlist(f);
    free(f);
  }
  return r;
}

FILE *freopen(const char *restrict path, const char *restrict mode, FILE *restrict f) {
  __ctk_flush(f);
  int sflags, flags = path ? mode_flags(mode, &sflags) : -1;
  int fd = flags < 0 ? -1 : __ctk_open(path, flags, 0666);
  if (fd < 0) {
    if (!path) errno = EBADF; /* changing the mode of the same file is not supported */
    fclose(f);
    return 0;
  }
  if (f->fd > 2) __ctk_close(f->fd); /* the standard descriptors stay the host's */
  seek_back = seek_back_fd;
  f->fd = fd;
  f->flags = sflags | (f->flags & __F_OWNBUF);
  f->pos = f->len = 0;
  f->unget = -1;
  if (f->buf == &f->one) f->buf = 0;
  if (!f->buf) {
    unsigned char *b = malloc(FILE_BUFSIZ);
    if (b) {
      f->buf = b;
      f->size = FILE_BUFSIZ;
      f->flags |= __F_OWNBUF;
    }
  }
  f->mode = f->buf ? _IOFBF : _IONBF;
  return f;
}

/* a decimal number after a prefix, into d (32 bytes) */
static void numbered(char *d, const char *prefix, unsigned n) {
  char digits[12];
  int k = 0;
  do digits[k++] = (char)('0' + n % 10);
  while ((n /= 10));
  strcpy(d, prefix);
  size_t at = strlen(d);
  while (k) d[at++] = digits[--k];
  d[at] = 0;
}

/* a file nobody else can name: created in the root of the file system, then unlinked (its descriptor keeps it) */
FILE *tmpfile(void) {
  static unsigned counter;
  char name[32];
  for (int tries = 0; tries < 1000; tries++) {
    numbered(name, "/.ctk-tmpfile-", counter++);
    int fd = __ctk_open(name, O_RDWR | O_CREAT | O_EXCL, 0600);
    if (fd >= 0) {
      __ctk_unlink(name);
      FILE *f = new_stream(fd, __F_READ | __F_WRITE);
      if (!f) __ctk_close(fd);
      return f;
    }
    if (errno != EEXIST) return 0;
  }
  return 0;
}

static int exists(const char *path) {
  const char *rel;
  __wasi_filestat st;
  int dir = __ctk_resolve(path, &rel);
  return dir >= 0 && !__wasi_path_filestat_get(dir, 1, rel, strlen(rel), &st);
}

/* a name that is not taken: /tmp/ctkN when the file system has a /tmp, else /ctk-tmpN */
char *tmpnam(char *s) {
  static char name[L_tmpnam];
  static unsigned counter;
  char *d = s ? s : name;
  const char *prefix = exists("/tmp") ? "/tmp/ctk" : "/ctk-tmp";
  do numbered(d, prefix, counter++);
  while (exists(d));
  return d;
}

int remove(const char *path) {
  if (!__ctk_unlink(path)) return 0;
  if (errno != EISDIR && errno != EPERM) return -1;
  return __ctk_rmdir(path);
}

int rename(const char *from, const char *to) {
  const char *a, *b;
  int da = __ctk_resolve(from, &a);
  if (da < 0) return -1;
  int db = __ctk_resolve(to, &b);
  if (db < 0) return -1;
  int e = __wasi_path_rename(da, a, strlen(a), db, b, strlen(b));
  if (e) {
    errno = e;
    return -1;
  }
  return 0;
}

int fseeko(FILE *f, long long off, int whence) {
  if (whence != SEEK_SET && whence != SEEK_CUR && whence != SEEK_END) {
    errno = EINVAL;
    return -1;
  }
  if (__ctk_flush(f)) return -1;
  if (whence == SEEK_CUR) off -= (f->flags & __F_IN ? (long long)(f->len - f->pos) : 0) + (f->unget >= 0);
  if (__ctk_lseek(f->fd, off, whence) < 0) return -1;
  f->pos = f->len = 0;
  f->flags &= ~(__F_IN | __F_EOF);
  f->unget = -1;
  return 0;
}

long long ftello(FILE *f) {
  if (__ctk_flush(f)) return -1;
  long long p = __ctk_lseek(f->fd, 0, SEEK_CUR);
  if (p < 0) return -1;
  return p - (f->flags & __F_IN ? (long long)(f->len - f->pos) : 0) - (f->unget >= 0);
}

int fseek(FILE *f, long off, int whence) { return fseeko(f, off, whence); }
long ftell(FILE *f) {
  long long p = ftello(f);
  if (p > 0x7fffffff) {
    errno = EOVERFLOW;
    return -1;
  }
  return (long)p;
}
void rewind(FILE *f) {
  fseek(f, 0, SEEK_SET);
  f->flags &= ~(__F_ERR | __F_EOF);
}
int fgetpos(FILE *restrict f, fpos_t *restrict pos) {
  long long p = ftello(f);
  if (p < 0) return -1;
  *pos = p;
  return 0;
}
int fsetpos(FILE *f, const fpos_t *pos) { return fseeko(f, *pos, SEEK_SET); }

int feof(FILE *f) { return !!(f->flags & __F_EOF); }
int ferror(FILE *f) { return !!(f->flags & __F_ERR); }
void clearerr(FILE *f) { f->flags &= ~(__F_ERR | __F_EOF); }
int fileno(FILE *f) { return f->fd; }

void perror(const char *s) {
  if (s && *s) {
    fputs(s, stderr);
    fputs(": ", stderr);
  }
  fputs(strerror(errno), stderr);
  fputc('\n', stderr);
}

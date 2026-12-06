/* stdio.c — the three standard streams on WASI file descriptors and the unformatted I/O functions. stdout is
   line-buffered, stderr unbuffered, stdin buffered (reading it flushes stdout first).
   Files: ctk-c's WASI hosts give a program no directories, so fopen opens files of an in-memory file system that
   lasts as long as the program runs. A program can write a file and read it back, seek in it, remove and rename
   it; nothing reaches the host's disk. */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "__libc.h"

struct __ctk_ramfile {
  char *name; /* null for tmpfile's */
  unsigned char *data;
  size_t len, cap;
  struct __ctk_ramfile *next;
};
static struct __ctk_ramfile *ramfiles;

static struct __ctk_ramfile *ram_find(const char *name, struct __ctk_ramfile ***link) {
  struct __ctk_ramfile **l = &ramfiles;
  for (; *l; l = &(*l)->next)
    if (!strcmp((*l)->name, name)) break;
  if (link) *link = l;
  return *l;
}

static size_t ram_write(FILE *f, const unsigned char *s, size_t n) {
  struct __ctk_ramfile *r = f->ram;
  size_t at = f->append ? r->len : f->rpos;
  if (at + n > r->cap) {
    size_t cap = r->cap ? r->cap : 256;
    while (cap < at + n) cap *= 2;
    unsigned char *d = realloc(r->data, cap);
    if (!d) {
      f->flags |= __F_ERR;
      errno = ENOMEM;
      return 0;
    }
    r->data = d;
    r->cap = cap;
  }
  if (at > r->len) memset(r->data + r->len, 0, at - r->len);
  memcpy(r->data + at, s, n);
  f->rpos = at + n;
  if (f->rpos > r->len) r->len = f->rpos;
  return n;
}

static unsigned char inbuf[BUFSIZ], outbuf[BUFSIZ];
static struct __ctk_file files[3] = {
    {0, _IOFBF, __F_READ, -1, inbuf, BUFSIZ, 0, 0},
    {1, _IOLBF, __F_WRITE, -1, outbuf, BUFSIZ, 0, 0},
    {2, _IONBF, __F_WRITE, -1, 0, 0, 0, 0},
};
FILE *const stdin = &files[0];
FILE *const stdout = &files[1];
FILE *const stderr = &files[2];

static int write_all(int fd, const unsigned char *p, size_t n) {
  while (n) {
    __wasi_iovec v = {p, n};
    size_t done = 0;
    if (__wasi_fd_write(fd, &v, 1, &done) != 0 || !done) return -1;
    p += done;
    n -= done;
  }
  return 0;
}

int __ctk_flush(FILE *f) {
  if ((f->flags & __F_WRITE) && f->pos) {
    size_t n = f->pos;
    f->pos = 0;
    if (write_all(f->fd, f->buf, n)) {
      f->flags |= __F_ERR;
      return EOF;
    }
  }
  return 0;
}

void __ctk_flush_all(void) {
  __ctk_flush(stdout);
  __ctk_flush(stderr);
}

/* write n bytes to f through its buffer; returns how many were written */
static size_t put(FILE *f, const unsigned char *s, size_t n) {
  if (!(f->flags & __F_WRITE)) {
    f->flags |= __F_ERR;
    errno = EBADF;
    return 0;
  }
  if (f->ram) return ram_write(f, s, n);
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
  __wasi_iovec v = {f->buf, f->size};
  size_t got = 0;
  if (__wasi_fd_read(f->fd, &v, 1, &got) != 0) {
    f->flags |= __F_ERR;
    return EOF;
  }
  if (!got) {
    f->flags |= __F_EOF;
    return EOF;
  }
  f->pos = 0;
  f->len = got;
  return 0;
}

int fgetc(FILE *f) {
  if (f->unget >= 0) {
    int c = f->unget;
    f->unget = -1;
    return c;
  }
  if (!(f->flags & __F_READ)) {
    f->flags |= __F_ERR;
    errno = EBADF;
    return EOF;
  }
  if (f->ram) {
    if (f->rpos < f->ram->len) return f->ram->data[f->rpos++];
    f->flags |= __F_EOF;
    return EOF;
  }
  if (f->pos >= f->len && fill(f)) return EOF;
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
  while (got < want) {
    int c = fgetc(f);
    if (c == EOF) break;
    d[got++] = (unsigned char)c;
  }
  return got / size;
}

int fflush(FILE *f) {
  if (!f) {
    __ctk_flush_all();
    return 0;
  }
  return __ctk_flush(f);
}

int setvbuf(FILE *restrict f, char *restrict buf, int mode, size_t size) {
  if (mode != _IOFBF && mode != _IOLBF && mode != _IONBF) return -1;
  __ctk_flush(f);
  f->mode = mode;
  if (buf && size) {
    f->buf = (unsigned char *)buf;
    f->size = size;
  }
  if (mode != _IONBF && !f->buf) f->mode = _IONBF;
  return 0;
}
void setbuf(FILE *restrict f, char *restrict buf) { setvbuf(f, buf, buf ? _IOFBF : _IONBF, BUFSIZ); }

/* "r", "w", "a", each with an optional "+" and "b"; "x" after "w" fails when the file exists */
static FILE *ram_open(struct __ctk_ramfile *r, const char *mode) {
  FILE *f = calloc(1, sizeof *f);
  if (!f) {
    errno = ENOMEM;
    return 0;
  }
  int plus = strchr(mode, '+') != 0;
  f->fd = -1;
  f->mode = _IONBF;
  f->unget = -1;
  f->ram = r;
  f->flags = mode[0] == 'r' ? __F_READ | (plus ? __F_WRITE : 0) : __F_WRITE | (plus ? __F_READ : 0);
  f->append = mode[0] == 'a';
  if (mode[0] == 'w') r->len = 0;
  if (f->append) f->rpos = r->len;
  return f;
}

FILE *fopen(const char *restrict path, const char *restrict mode) {
  if (mode[0] != 'r' && mode[0] != 'w' && mode[0] != 'a') {
    errno = EINVAL;
    return 0;
  }
  struct __ctk_ramfile *r = ram_find(path, 0);
  if (r && mode[0] == 'w' && strchr(mode, 'x')) {
    errno = EEXIST;
    return 0;
  }
  if (!r) {
    if (mode[0] == 'r') {
      errno = ENOENT;
      return 0;
    }
    r = calloc(1, sizeof *r);
    char *name = r ? malloc(strlen(path) + 1) : 0;
    if (!name) {
      free(r);
      errno = ENOMEM;
      return 0;
    }
    r->name = strcpy(name, path);
    r->next = ramfiles;
    ramfiles = r;
  }
  return ram_open(r, mode);
}

FILE *freopen(const char *restrict path, const char *restrict mode, FILE *restrict f) {
  FILE *n = path ? fopen(path, mode) : 0;
  if (!n) return 0;
  __ctk_flush(f);
  if (f->ram && !f->ram->name) { /* a tmpfile: gone when its stream is */
    free(f->ram->data);
    free(f->ram);
  }
  *f = *n;
  free(n);
  return f;
}

FILE *tmpfile(void) {
  struct __ctk_ramfile *r = calloc(1, sizeof *r);
  if (!r) {
    errno = ENOMEM;
    return 0;
  }
  return ram_open(r, "w+");
}

char *tmpnam(char *s) {
  static char name[L_tmpnam];
  static unsigned counter;
  char *d = s ? s : name;
  do {
    unsigned n = counter++, k = 0;
    char digits[12];
    do digits[k++] = (char)('0' + n % 10);
    while ((n /= 10) && k < 10);
    strcpy(d, "/tmp/ctk");
    size_t at = strlen(d);
    while (k) d[at++] = digits[--k];
    d[at] = 0;
  } while (ram_find(d, 0));
  return d;
}

int fclose(FILE *f) {
  int r = __ctk_flush(f);
  if (f->ram) {
    if (!f->ram->name) {
      free(f->ram->data);
      free(f->ram);
    }
    /* a standard stream reopened on a file (freopen) is a static object: it is closed, not freed */
    if (f >= files && f < files + 3) {
      f->ram = 0;
      f->flags = 0;
    } else
      free(f);
  }
  return r;
}

int remove(const char *path) {
  struct __ctk_ramfile **link, *r = ram_find(path, &link);
  if (!r) {
    errno = ENOENT;
    return -1;
  }
  *link = r->next; /* streams still open on it keep its data (it is not freed) */
  return 0;
}

int rename(const char *from, const char *to) {
  struct __ctk_ramfile *r = ram_find(from, 0);
  if (!r) {
    errno = ENOENT;
    return -1;
  }
  if (!strcmp(from, to)) return 0;
  char *name = malloc(strlen(to) + 1);
  if (!name) {
    errno = ENOMEM;
    return -1;
  }
  if (ram_find(to, 0)) remove(to);
  r->name = strcpy(name, to);
  return 0;
}

int fseek(FILE *f, long off, int whence) {
  if (!f->ram) {
    errno = ESPIPE;
    return -1;
  }
  long base = whence == SEEK_SET ? 0 : whence == SEEK_CUR ? (long)f->rpos : whence == SEEK_END ? (long)f->ram->len : -1;
  if (base < 0 || base + off < 0) {
    errno = EINVAL;
    return -1;
  }
  f->rpos = (size_t)(base + off);
  f->unget = -1;
  f->flags &= ~__F_EOF;
  return 0;
}
long ftell(FILE *f) {
  if (!f->ram) {
    errno = ESPIPE;
    return -1;
  }
  return (long)f->rpos - (f->unget >= 0);
}
void rewind(FILE *f) {
  fseek(f, 0, SEEK_SET);
  f->flags &= ~(__F_ERR | __F_EOF);
}
int fgetpos(FILE *restrict f, fpos_t *restrict pos) {
  long p = ftell(f);
  if (p < 0) return -1;
  *pos = p;
  return 0;
}
int fsetpos(FILE *f, const fpos_t *pos) { return fseek(f, (long)*pos, SEEK_SET); }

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

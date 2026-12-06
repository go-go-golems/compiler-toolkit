/* stdio.c — the three standard streams on WASI file descriptors and the unformatted I/O functions. stdout is
   line-buffered, stderr unbuffered, stdin buffered (reading it flushes stdout first). There is no file system:
   fopen fails with ENOENT, and so do remove, rename and tmpfile. */
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include "__libc.h"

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

FILE *fopen(const char *restrict path, const char *restrict mode) {
  (void)path;
  (void)mode;
  errno = ENOENT;
  return 0;
}
FILE *freopen(const char *restrict path, const char *restrict mode, FILE *restrict f) {
  (void)f;
  return fopen(path, mode);
}
FILE *tmpfile(void) { return fopen("", "w+"); }
char *tmpnam(char *s) {
  static char name[L_tmpnam] = "/tmp/ctk-c-tmp";
  return s ? strcpy(s, name) : name;
}
int fclose(FILE *f) { return __ctk_flush(f); }
int remove(const char *path) {
  (void)path;
  errno = ENOENT;
  return -1;
}
int rename(const char *from, const char *to) {
  (void)from;
  (void)to;
  errno = ENOENT;
  return -1;
}

int fseek(FILE *f, long off, int whence) {
  (void)f;
  (void)off;
  (void)whence;
  errno = ESPIPE;
  return -1;
}
long ftell(FILE *f) {
  (void)f;
  errno = ESPIPE;
  return -1;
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

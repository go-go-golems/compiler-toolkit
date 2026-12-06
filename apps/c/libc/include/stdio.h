/* stdio.h — ctk-c's C library. Three streams on WASI file descriptors 0, 1 and 2 (stdout is line-buffered, stderr
   unbuffered); fopen opens files through the directories the WASI host preopens (libc/src/stdio.c, fd.c). */
#ifndef __CTK_STDIO_H
#define __CTK_STDIO_H
#include <stddef.h>

typedef struct __ctk_file FILE;
typedef long long fpos_t;
extern FILE *const stdin;
extern FILE *const stdout;
extern FILE *const stderr;
#define stdin stdin
#define stdout stdout
#define stderr stderr

#define EOF (-1)
#define BUFSIZ 1024
#define FILENAME_MAX 4096
#define FOPEN_MAX 8
#define L_tmpnam 20
#define TMP_MAX 10000
#define _IOFBF 0
#define _IOLBF 1
#define _IONBF 2
#define SEEK_SET 0
#define SEEK_CUR 1
#define SEEK_END 2

int printf(const char *restrict fmt, ...);
int fprintf(FILE *restrict f, const char *restrict fmt, ...);
int sprintf(char *restrict s, const char *restrict fmt, ...);
int snprintf(char *restrict s, size_t n, const char *restrict fmt, ...);
int vprintf(const char *restrict fmt, __builtin_va_list ap);
int vfprintf(FILE *restrict f, const char *restrict fmt, __builtin_va_list ap);
int vsprintf(char *restrict s, const char *restrict fmt, __builtin_va_list ap);
int vsnprintf(char *restrict s, size_t n, const char *restrict fmt, __builtin_va_list ap);
int dprintf(int fd, const char *restrict fmt, ...);

int scanf(const char *restrict fmt, ...);
int fscanf(FILE *restrict f, const char *restrict fmt, ...);
int sscanf(const char *restrict s, const char *restrict fmt, ...);
int vscanf(const char *restrict fmt, __builtin_va_list ap);
int vfscanf(FILE *restrict f, const char *restrict fmt, __builtin_va_list ap);
int vsscanf(const char *restrict s, const char *restrict fmt, __builtin_va_list ap);

int fputc(int c, FILE *f);
int putc(int c, FILE *f);
int putchar(int c);
int fputs(const char *restrict s, FILE *restrict f);
int puts(const char *s);
size_t fwrite(const void *restrict p, size_t size, size_t n, FILE *restrict f);
int fgetc(FILE *f);
int getc(FILE *f);
int getchar(void);
int ungetc(int c, FILE *f);
char *fgets(char *restrict s, int n, FILE *restrict f);
size_t fread(void *restrict p, size_t size, size_t n, FILE *restrict f);

FILE *fopen(const char *restrict path, const char *restrict mode);
FILE *freopen(const char *restrict path, const char *restrict mode, FILE *restrict f);
/* no processes under WASI: popen fails with ENOSYS (libc/src/process.c) */
FILE *popen(const char *cmd, const char *mode);
int pclose(FILE *f);
int fclose(FILE *f);
int fflush(FILE *f);
int setvbuf(FILE *restrict f, char *restrict buf, int mode, size_t size);
void setbuf(FILE *restrict f, char *restrict buf);
int fseek(FILE *f, long off, int whence);
long ftell(FILE *f);
void rewind(FILE *f);
int fgetpos(FILE *restrict f, fpos_t *restrict pos);
int fsetpos(FILE *f, const fpos_t *pos);
int feof(FILE *f);
int ferror(FILE *f);
void clearerr(FILE *f);
int fileno(FILE *f);
void perror(const char *s);
int remove(const char *path);
int rename(const char *from, const char *to);
FILE *tmpfile(void);
char *tmpnam(char *s);
/* POSIX */
FILE *fdopen(int fd, const char *mode);
int fseeko(FILE *f, long long off, int whence);
long long ftello(FILE *f);
long getdelim(char **restrict line, size_t *restrict cap, int delim, FILE *restrict f);
long getline(char **restrict line, size_t *restrict cap, FILE *restrict f);
#endif

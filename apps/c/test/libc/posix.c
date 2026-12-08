/* posix: the POSIX file calls of unistd.h, fcntl.h and sys/stat.h (open, read, write, lseek, pread, pwrite, close,
   ftruncate, stat, fstat, mkdir, rmdir, unlink, access), with fdopen, getline, a hole made by seeking past the end,
   and their errors by name (errno's numbers are WASI's on ctk-c, Linux's in glibc). Every path is relative: glibc's
   expectations were made in an empty scratch directory, ctk-c's runs have an empty file system. */
#define _POSIX_C_SOURCE 200809L /* glibc: the POSIX functions under -std=c11 */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

static const char *ename(int e) {
  switch (e) {
  case 0: return "0";
  case ENOENT: return "ENOENT";
  case EEXIST: return "EEXIST";
  case ENOTEMPTY: return "ENOTEMPTY";
  case EISDIR: return "EISDIR";
  case ENOTDIR: return "ENOTDIR";
  case EBADF: return "EBADF";
  case EINVAL: return "EINVAL";
  default: return "other";
  }
}

#define SHOW(expr)                                                                                                     \
  do {                                                                                                                 \
    errno = 0;                                                                                                         \
    long long r_ = (long long)(expr);                                                                                  \
    printf("%-46s = %lld %s\n", #expr, r_, r_ < 0 ? ename(errno) : "");                                                \
  } while (0)

int main(void) {
  char buf[64];
  struct stat st;
  int fd = open("p1.txt", O_WRONLY | O_CREAT | O_TRUNC, 0644);
  printf("open for writing: %s\n", fd >= 0 ? "ok" : ename(errno));
  SHOW(write(fd, "0123456789", 10));
  SHOW(lseek(fd, 0, SEEK_CUR));
  SHOW(lseek(fd, 2, SEEK_SET));
  SHOW(write(fd, "XY", 2));
  SHOW(read(fd, buf, 4));
  SHOW(close(fd));
  SHOW(close(fd));

  fd = open("p1.txt", O_RDONLY);
  memset(buf, 0, sizeof buf);
  SHOW(read(fd, buf, sizeof buf - 1));
  printf("contents [%s]\n", buf);
  SHOW(read(fd, buf, sizeof buf - 1));
  SHOW(write(fd, "z", 1));
  SHOW(pread(fd, buf, 3, 4));
  printf("pread [%.3s]\n", buf);
  SHOW(lseek(fd, -3, SEEK_END));
  SHOW(lseek(fd, -30, SEEK_SET));
  SHOW(fstat(fd, &st));
  printf("fstat: regular %d, directory %d, size %lld\n", S_ISREG(st.st_mode), S_ISDIR(st.st_mode), (long long)st.st_size);
  close(fd);

  fd = open("p1.txt", O_WRONLY | O_APPEND);
  SHOW(lseek(fd, 0, SEEK_SET));
  SHOW(write(fd, "AB", 2));
  SHOW(ftruncate(fd, 5));
  SHOW(fstat(fd, &st));
  printf("size after ftruncate %lld\n", (long long)st.st_size);
  close(fd);
  fd = open("p1.txt", O_RDWR); /* (pwrite on an O_APPEND descriptor appends on Linux: not portable) */
  SHOW(pwrite(fd, "pq", 2, 3));
  SHOW(pread(fd, buf, 8, 0));
  printf("after pwrite [%.5s]\n", buf);
  close(fd);
  SHOW(open("p1.txt", O_WRONLY | O_CREAT | O_EXCL, 0644));
  SHOW(open("missing.txt", O_RDONLY));
  SHOW(stat("p1.txt", &st));
  printf("stat: regular %d, size %lld\n", S_ISREG(st.st_mode), (long long)st.st_size);
  SHOW(stat("missing.txt", &st));
  SHOW(access("p1.txt", R_OK));
  SHOW(access("missing.txt", F_OK));

  SHOW(mkdir("pdir", 0755));
  SHOW(mkdir("pdir", 0755));
  SHOW(stat("pdir", &st));
  printf("stat pdir: directory %d\n", S_ISDIR(st.st_mode));
  fd = open("pdir/inner.txt", O_RDWR | O_CREAT, 0644);
  SHOW(write(fd, "inner", 5));
  close(fd);
  SHOW(open("p1.txt/x", O_RDONLY));
  SHOW(rmdir("pdir"));
  SHOW(unlink("pdir"));
  fd = open("pdir", O_RDONLY | O_DIRECTORY);
  printf("open a directory: %s\n", fd >= 0 ? "ok" : ename(errno));
  SHOW(read(fd, buf, 4));
  close(fd);
  SHOW(rename("pdir/inner.txt", "moved.txt"));
  SHOW(rmdir("pdir"));
  SHOW(rmdir("pdir"));
  SHOW(rename("moved.txt", "p1.txt"));
  fd = open("p1.txt", O_RDONLY);
  memset(buf, 0, sizeof buf);
  SHOW(read(fd, buf, sizeof buf - 1));
  printf("after rename [%s]\n", buf);
  close(fd);

  /* a hole: seek past the end and write, then read the zeros back; then stdio on the descriptor */
  fd = open("hole.bin", O_RDWR | O_CREAT | O_TRUNC, 0644);
  SHOW(lseek(fd, 6, SEEK_SET));
  SHOW(write(fd, "!", 1));
  SHOW(lseek(fd, 0, SEEK_SET));
  SHOW(read(fd, buf, sizeof buf));
  for (int i = 0; i < 7; i++) printf("%d ", buf[i]);
  printf("\n");
  FILE *f = fdopen(fd, "r+");
  SHOW(fseek(f, 0, SEEK_END));
  fprintf(f, "\nline two\nthree");
  rewind(f);
  char *line = 0;
  size_t cap = 0;
  long n;
  while ((n = getline(&line, &cap, f)) >= 0) printf("getline %ld [%.*s]\n", n, (int)n - (n && line[n - 1] == '\n'), line);
  free(line);
  SHOW(fclose(f));
  SHOW(remove("hole.bin"));
  SHOW(remove("p1.txt"));
  SHOW(remove("p1.txt"));
  SHOW(mkdir("d2", 0755));
  SHOW(remove("d2"));
  SHOW(stat("d2", &st));

  /* fdopen(fd, "a") on a descriptor opened without O_APPEND, at offset 0: the stream still appends (PR #11 review) */
  fd = open("app.txt", O_RDWR | O_CREAT | O_TRUNC, 0644);
  SHOW(write(fd, "abc", 3));
  SHOW(lseek(fd, 0, SEEK_SET));
  f = fdopen(fd, "a");
  SHOW(!!(fcntl(fd, F_GETFL) & O_APPEND));
  SHOW(fputs("d", f) >= 0);
  SHOW(fclose(f));
  memset(buf, 0, sizeof buf);
  fd = open("app.txt", O_RDONLY);
  SHOW(read(fd, buf, sizeof buf));
  printf("[%s]\n", buf);
  SHOW(close(fd));
  SHOW(remove("app.txt"));
  return 0;
}

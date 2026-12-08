/* escape: the WASI host's file calls, called directly, with paths that try to leave the preopened directory (fd 3):
   `..` past it, absolute paths, a `..` after a subdirectory, and (when the host directory has one) a symbolic link
   to a file outside. Each must be refused; the paths that stay inside must work. Prints one line per call: its name
   and the WASI errno (0 for success). test/wasi-fs.test.ts runs it on every engine. */
#include <stdio.h>
#include <string.h>

#define W(name) __attribute__((import_module("wasi_snapshot_preview1"), import_name(#name)))
W(path_open) int w_open(int dirfd, unsigned lookup, const char *path, unsigned long len, unsigned oflags,
                        unsigned long long rights, unsigned long long inh, unsigned fdflags, int *fd);
W(path_unlink_file) int w_unlink(int dirfd, const char *path, unsigned long len);
W(path_create_directory) int w_mkdir(int dirfd, const char *path, unsigned long len);
W(path_remove_directory) int w_rmdir(int dirfd, const char *path, unsigned long len);
W(path_rename) int w_rename(int fd1, const char *p1, unsigned long l1, int fd2, const char *p2, unsigned long l2);
W(path_filestat_get) int w_stat(int dirfd, unsigned lookup, const char *path, unsigned long len, void *st);
W(fd_close) int w_close(int fd);

#define READ (1ull << 1)
#define WRITE (1ull << 6)

static void open_(const char *path, unsigned oflags, unsigned long long rights) {
  int fd = -1;
  int e = w_open(3, 1, path, strlen(path), oflags, rights, rights, 0, &fd);
  printf("open %s: %d\n", path, e);
  if (!e) w_close(fd);
}

int main(int argc, char **argv) {
  unsigned char st[64];
  open_("inside.txt", 0, READ);
  open_("sub/../inside.txt", 0, READ);
  open_("../outside.txt", 0, READ);
  open_("sub/../../outside.txt", 0, READ);
  open_("/etc/passwd", 0, READ);
  open_("../created.txt", 1, WRITE);
  open_("/created.txt", 1, WRITE);
  printf("stat ../outside.txt: %d\n", w_stat(3, 1, "../outside.txt", 14, st));
  printf("unlink ../outside.txt: %d\n", w_unlink(3, "../outside.txt", 14));
  printf("mkdir ../newdir: %d\n", w_mkdir(3, "../newdir", 9));
  printf("rmdir ..: %d\n", w_rmdir(3, "..", 2));
  printf("rename inside.txt ../moved.txt: %d\n", w_rename(3, "inside.txt", 10, 3, "../moved.txt", 12));
  printf("rename ../outside.txt stolen.txt: %d\n", w_rename(3, "../outside.txt", 14, 3, "stolen.txt", 10));
  if (argc > 1 && !strcmp(argv[1], "link")) {
    open_("link-out", 0, READ);
    open_("sub/link-dir/outside.txt", 0, READ);
  }
  printf("stat inside.txt: %d\n", w_stat(3, 1, "inside.txt", 10, st));
  return 0;
}

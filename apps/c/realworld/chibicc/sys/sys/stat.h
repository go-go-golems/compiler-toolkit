/* sys/stat.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_SYS_STAT_H
#define CTK_SYS_SYS_STAT_H
#include <sys/types.h>
struct stat {
  unsigned long st_dev, st_ino, st_nlink;
  mode_t st_mode;
  uid_t st_uid;
  gid_t st_gid;
  int __pad0;
  unsigned long st_rdev;
  off_t st_size;
  long st_blksize, st_blocks;
  time_t st_atime;
  long st_atime_nsec;
  time_t st_mtime;
  long st_mtime_nsec;
  time_t st_ctime;
  long st_ctime_nsec;
  long __unused[3];
};
int stat(const char *path, struct stat *st);
int fstat(int fd, struct stat *st);
int mkdir(const char *path, mode_t mode);
#endif

/* sys/types.h — ctk-c's C library: the POSIX types of the file calls (wasm32: off_t is 64 bits, as WASI's offsets) */
#ifndef __CTK_SYS_TYPES_H
#define __CTK_SYS_TYPES_H
#include <stddef.h>
typedef long ssize_t;
typedef long long off_t;
typedef unsigned mode_t;
typedef int pid_t;
typedef unsigned uid_t;
typedef unsigned gid_t;
typedef unsigned long long dev_t;
typedef unsigned long long ino_t;
typedef unsigned long long nlink_t;
typedef long blksize_t;
typedef long long blkcnt_t;
typedef long suseconds_t;
typedef unsigned useconds_t;
#ifndef __CTK_TIME_T
#define __CTK_TIME_T
typedef long long time_t;
#endif
#endif

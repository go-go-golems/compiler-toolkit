/* errno.c — errno (one thread) and strerror */
#include <errno.h>
#include <string.h>

int errno;

char *strerror(int e) {
  switch (e) {
  case 0: return "Success";
  case EDOM: return "Numerical argument out of domain";
  case ERANGE: return "Numerical result out of range";
  case EILSEQ: return "Illegal byte sequence";
  case EINVAL: return "Invalid argument";
  case ENOENT: return "No such file or directory";
  case ENOMEM: return "Out of memory";
  case EBADF: return "Bad file descriptor";
  case EACCES: return "Permission denied";
  case EEXIST: return "File exists";
  case EIO: return "I/O error";
  case ENOSYS: return "Function not implemented";
  case ESPIPE: return "Invalid seek";
  case EPIPE: return "Broken pipe";
  case EOVERFLOW: return "Value too large for data type";
  default: return "Unknown error";
  }
}

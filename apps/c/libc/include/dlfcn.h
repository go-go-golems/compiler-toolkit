/* dlfcn.h — ctk-c's C library: a WASI module cannot load code, so dlopen fails and dlerror says why
   (libc/src/dlfcn.c) */
#ifndef __CTK_DLFCN_H
#define __CTK_DLFCN_H
#define RTLD_LAZY 1
#define RTLD_NOW 2
#define RTLD_NOLOAD 4
#define RTLD_GLOBAL 0x100
#define RTLD_LOCAL 0
#define RTLD_NODELETE 0x1000
#define RTLD_DEFAULT ((void *)0)
void *dlopen(const char *file, int mode);
void *dlsym(void *restrict handle, const char *restrict name);
int dlclose(void *handle);
char *dlerror(void);
#endif

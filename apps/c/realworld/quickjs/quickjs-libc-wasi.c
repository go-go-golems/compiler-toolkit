/* quickjs-libc-wasi.c — QuickJS's std and os modules (quickjs-libc.c, unchanged) as ctk-c and the clang reference
   build compile them on WASI. quickjs-libc.c is written for POSIX; wasi-libc, ctk-c's C library since CTK-018 (and the
   reference's), leaves out what a WASI command cannot do: processes, pipes to commands, terminals, user ids, signals
   to other processes, native modules. This file supplies those for this translation unit only, each failing as POSIX
   allows, before including quickjs-libc.c; <termios.h> and <sys/wait.h>, which wasi-libc does not have, are in
   ours:wasi/ (the manifest's include path). The runs reach none of them: test_std_wasi.js leaves out the tests of
   processes and pipes, and no run loads a native module. Until CTK-018 ctk-c's own C library had these stubs. */
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <sys/types.h>
#include <unistd.h>
#include <dlfcn.h>

static FILE *popen(const char *command, const char *mode) {
  (void)command, (void)mode;
  errno = ENOSYS;
  return NULL;
}
static int pclose(FILE *f) {
  (void)f;
  errno = ECHILD;
  return -1;
}
static pid_t fork(void) {
  errno = ENOSYS;
  return -1;
}
static int execve(const char *path, char *const argv[], char *const envp[]) {
  (void)path, (void)argv, (void)envp;
  errno = ENOSYS;
  return -1;
}
static int setuid(uid_t uid) {
  (void)uid;
  errno = EPERM;
  return -1;
}
static int setgid(gid_t gid) {
  (void)gid;
  errno = EPERM;
  return -1;
}
/* a signal to the process itself is raised (wasi-libc's emulated signals); there is no other process */
static int kill(pid_t pid, int sig) {
  if (pid == 0 || pid == getpid()) return raise(sig);
  errno = ESRCH;
  return -1;
}
/* native modules: wasi-libc's libdl is not linked, and a WASI command cannot load one */
void *dlopen(const char *file, int mode) {
  (void)file, (void)mode;
  return NULL;
}
void *dlsym(void *restrict handle, const char *restrict name) {
  (void)handle, (void)name;
  return NULL;
}
int dlclose(void *handle) {
  (void)handle;
  return -1;
}
char *dlerror(void) {
  return "dynamic loading is not supported on WASI";
}

#include "quickjs-libc.c"

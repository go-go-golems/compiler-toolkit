// classify.ts — every failure gets one class (CTK-011's plan, "Failures: sort, shrink, keep"):
//   refused feature           ctk-c refuses something the project uses, on purpose (VLAs, _Complex, inline asm, …)
//   missing library function  a C library function or header the project needs that ctk-c's library lacks
//   compiler crash            ctk-c threw something that is not a C error (a bug in ctk-c)
//   link error                an undefined reference to something that is not a library function, a duplicate, …
//   compile error             any other error ctk-c reports (a bug in ctk-c, or in the manifest)
//   wrong output              the run ended but its output, its files or its exit code are not what the check wants
//   trap                      the module trapped (`wasm trap: …`, exit 134)
//   undefined behaviour       the interpreter stopped with mid's UBError (exit 70): a fact ctk-c asserted did not hold
//                             (C's signed overflow, pointer arithmetic out of its object, …): the program's undefined
//                             behaviour, or a wrong fact of ctk-c's
//   timeout                   the run did not end in time
//   engine error              the engine could not run the module (apps/wasm's backends failed, a host crashed)
//   reference build failed    the oracle could not be built (clang refused the project as we configured it)

export type FailClass =
  | 'refused feature'
  | 'missing library function'
  | 'compiler crash'
  | 'link error'
  | 'compile error'
  | 'wrong output'
  | 'trap'
  | 'undefined behaviour'
  | 'timeout'
  | 'engine error'
  | 'reference build failed';

/** the functions of C11's library and of POSIX that a project may call (an undefined reference to one of them is the
    library's gap, not the project's) */
const LIBRARY = new Set(
  `abort abs acos acosh asctime asin asinh assert atan atan2 atanh atexit atof atoi atol atoll bsearch btowc cbrt ceil
  clearerr clock copysign cos cosh ctime difftime div erf erfc exit exp exp2 expm1 fabs fclose fdim feof ferror fflush
  fgetc fgetpos fgets fgetwc floor fma fmax fmin fmod fopen fprintf fputc fputs fread free freopen frexp fscanf fseek
  fsetpos ftell fwrite getc getchar getenv gets gmtime hypot ilogb isalnum isalpha isblank iscntrl isdigit isgraph
  islower isprint ispunct isspace isupper isxdigit labs ldexp ldiv lgamma llabs lldiv llrint llround localeconv
  localtime log log10 log1p log2 logb longjmp lrint lround malloc calloc realloc mblen mbstowcs mbtowc mbrtowc wcrtomb
  memchr memcmp memcpy memmove memset mktime modf nan nearbyint nextafter nexttoward perror pow printf putc putchar
  puts qsort quick_exit raise rand remainder remove remquo rename rewind rint round scalbn scalbln scanf setbuf setjmp
  setlocale setvbuf signal sin sinh snprintf sprintf sqrt srand sscanf strcat strchr strcmp strcoll strcpy strcspn
  strerror strftime strlen strncat strncmp strncpy strpbrk strrchr strspn strstr strtod strtof strtok strtol strtold
  strtoll strtoul strtoull strxfrm system tan tanh tgamma time timespec_get tmpfile tmpnam tolower toupper trunc ungetc
  vfprintf vfscanf vprintf vscanf vsnprintf vsprintf vsscanf wcstombs wctomb aligned_alloc at_quick_exit _Exit
  access alarm chdir chmod close closedir creat dup dup2 execv execve execvp fchmod fcntl fdopen fileno fork fstat
  fsync ftruncate getcwd getline getdelim getopt getpid gettimeofday isatty kill link lseek lstat mkdir mkstemp
  mmap munmap open opendir pipe popen pclose posix_memalign pread pwrite read readdir readlink realpath rmdir sleep
  stat strdup strndup strcasecmp strncasecmp strtok_r symlink sysconf times truncate umask uname unlink usleep wait
  waitpid write clock_gettime nanosleep sigaction sigemptyset sigsetjmp siglongjmp _setjmp _longjmp utime`.split(/\s+/),
);

/** the class of a compile error (a CError's message: `file:line:col: error: …`) */
export function classifyCompileError(message: string): FailClass {
  const m = message.split('\n')[0];
  if (/internal:/.test(m)) return 'compiler crash';
  if (/(is|are) not supported|setjmp\.h: setjmp and longjmp are not supported/.test(m)) return 'refused feature';
  const header = m.match(/'([^']+\.h)' file not found/);
  if (header) return 'missing library function';
  const undef = m.match(/undefined reference to '([^']+)'/);
  if (undef) return LIBRARY.has(undef[1]) ? 'missing library function' : 'link error';
  if (/duplicate definition|redeclared as a different kind/.test(m)) return 'link error';
  return 'compile error';
}

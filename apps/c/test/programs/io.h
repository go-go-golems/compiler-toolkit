/* io.h — what the test host (src/run/test-host.ts) provides; libc proper is phase C2 */
int putchar(int c);
int puts(const char *s);
void print_int(int v);
void print_uint(unsigned v);
void print_i64(long long v);
void print_u64(unsigned long long v);
void print_double(double v);
void print_str(const char *s);
void exit(int code);
#define NL() putchar('\n')
#define SHOW(label, v) (print_str(label), print_str(" = "), print_int(v), NL())

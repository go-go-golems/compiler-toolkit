// PID 1 in a disposable, single-CPU VM. Never attach a scheduler from the host.
#include <bpf/bpf.h>
#include <bpf/libbpf.h>
#include <errno.h>
#include <fcntl.h>
#include <sched.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mount.h>
#include <sys/reboot.h>
#include <sys/resource.h>
#include <unistd.h>

#ifndef SCHED_EXT
#define SCHED_EXT 7
#endif

static void stop(void) {
    fflush(NULL);
    reboot(RB_POWER_OFF);
    for (;;) pause();
}
static void check(int ok, const char *what) {
    if (!ok) {
        printf("SCX_FAIL %s (%s)\n", what, strerror(errno));
        stop();
    }
}
static void observe(int fd, int priority, unsigned expected) {
    struct sched_param param = {0};
    check(setpriority(PRIO_PROCESS, 0, priority) == 0, "setpriority");
    check(sched_setscheduler(0, SCHED_EXT, &param) == 0, "opt in");
    // Sleeping and waking gives the guest a runnable task to enqueue.
    usleep(1000);
    unsigned key = 0;
    unsigned long long decision = 0;
    check(bpf_map_lookup_elem(fd, &key, &decision) == 0, "read decision");
    printf("nice=%d weight=%u slice_ns=%u\n", priority, (unsigned)(decision >> 32), (unsigned)decision);
    check((unsigned)decision == expected, "unexpected slice");
    check(sched_setscheduler(0, SCHED_OTHER, &param) == 0, "opt out");
}

// Exercise the lifecycle in Linux v6.17 selftests/sched_ext/{minimal,reload_loop}.c
// with our own scheduler. Match the two workers and 1024 trials per worker.
// Contention may reject an attach. A successful link must be detachable.
struct trials { struct bpf_map *ops; unsigned attached; int failed; };
static void *reload(void *arg) {
    struct trials *t = arg;
    for (unsigned i = 0; i < 1024; ++i) {
        struct bpf_link *link = bpf_map__attach_struct_ops(t->ops);
        if (!link) continue;
        ++t->attached;
        if (bpf_link__destroy(link)) {
            t->failed = 1;
            break;
        }
    }
    return NULL;
}

static void lifecycle(struct bpf_map *ops) {
    struct bpf_link *single = bpf_map__attach_struct_ops(ops);
    check(single && !bpf_link__destroy(single), "minimal lifecycle");
    puts("SCX_MINIMAL detached");

    pthread_t workers[2];
    struct trials trials[2] = {{.ops = ops}, {.ops = ops}};
    for (int i = 0; i < 2; ++i)
        check(!pthread_create(&workers[i], NULL, reload, &trials[i]), "start reload");
    unsigned successes = 0;
    for (int i = 0; i < 2; ++i) {
        check(!pthread_join(workers[i], NULL), "join reload");
        check(!trials[i].failed, "destroy link");
        successes += trials[i].attached;
    }
    check(successes > 0, "no successful reloads");
    printf("SCX_RELOAD attached=%u attempts=2048\n", successes);
}

int main(void) {
    if (getpid() != 1) return 1;
    mount("devtmpfs", "/dev", "devtmpfs", 0, "");
    int console = open("/dev/console", O_RDWR);
    if (console < 0) return 1;
    for (int i = 0; i <= 2; ++i) dup2(console, i);
    setbuf(stdout, NULL);
    check(!mount("proc", "/proc", "proc", 0, ""), "proc");
    check(!mount("sysfs", "/sys", "sysfs", 0, ""), "sys");
    FILE *cmd = fopen("/proc/cmdline", "r");
    char line[1024];
    check(cmd && fgets(line, sizeof(line), cmd) && strstr(line, "ctk_scx_guest=1"), "guest marker");
    fclose(cmd);
    struct bpf_object *obj = bpf_object__open_file("/policy.bpf.o", NULL);
    check(obj != NULL, "open ELF");
    check(!bpf_object__load(obj), "load object");
    puts("SCX_LOADED");
    struct bpf_map *ops = bpf_object__find_map_by_name(obj, "ctk_ops");
    struct bpf_map *bss = bpf_object__find_map_by_name(obj, ".bss");
    check(ops && bss && bpf_map__value_size(bss) == sizeof(unsigned long long), "find maps");
    lifecycle(ops);
    struct bpf_link *link = bpf_map__attach_struct_ops(ops);
    check(link != NULL, "attach");
    FILE *name = fopen("/sys/kernel/sched_ext/root/ops", "r");
    check(name && fgets(line, sizeof(line), name) && !strcmp(line, "ctk_slice\n"), "registered name");
    fclose(name);
    puts("SCX_ATTACHED ctk_slice");
    int fd = bpf_map__fd(bss);
    observe(fd, 0, 2000000);
    observe(fd, 5, 1000000);
    observe(fd, -5, 4000000);
    check(!bpf_link__destroy(link), "detach");
    bpf_object__close(obj);
    puts("SCX_PASS detached");
    stop();
}

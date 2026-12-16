// Run a trusted test process with ordinary file modifications limited to
// its disposable working tree. Reading the OS and SBCL installation is
// required. This is not an execution service for untrusted programs.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/landlock.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>

static void require_success(int rc, const char *where) {
    if (rc < 0) {
        perror(where);
        exit(EXIT_FAILURE);
    }
}

int main(int argc, char **argv) {
    int abi = syscall(SYS_landlock_create_ruleset, NULL, 0,
                      LANDLOCK_CREATE_RULESET_VERSION);
    require_success(abi, "Landlock ABI");
    printf("LANDLOCK ABI %d\n", abi);
    fflush(stdout);
    if (abi < 3) {
        fputs("Landlock ABI 3 needed for truncation control\n", stderr);
        return EXIT_FAILURE;
    }
    // linux/landlock.h, tuple of UAPI rights added by ABI 2 and 3.
    // uu's kernel headers only name the first 13 bits. Probe the actual
    // running ABI above before selecting either right.
    const unsigned long long refer = 1ULL << 13, truncate_file = 1ULL << 14;
    struct landlock_ruleset_attr rules = {
        .handled_access_fs =
            LANDLOCK_ACCESS_FS_WRITE_FILE | truncate_file |
            LANDLOCK_ACCESS_FS_REMOVE_DIR | LANDLOCK_ACCESS_FS_REMOVE_FILE |
            LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_DIR |
            LANDLOCK_ACCESS_FS_MAKE_REG | LANDLOCK_ACCESS_FS_MAKE_SOCK |
            LANDLOCK_ACCESS_FS_MAKE_FIFO | LANDLOCK_ACCESS_FS_MAKE_BLOCK |
            LANDLOCK_ACCESS_FS_MAKE_SYM | refer,
    };
    int fd = syscall(SYS_landlock_create_ruleset, &rules, sizeof rules, 0);
    require_success(fd, "landlock_create_ruleset");
    struct landlock_path_beneath_attr root = {
        .allowed_access = rules.handled_access_fs,
        .parent_fd = open(".", O_PATH | O_DIRECTORY | O_CLOEXEC),
    };
    require_success(root.parent_fd, "open disposable root");
    require_success(syscall(SYS_landlock_add_rule, fd,
                            LANDLOCK_RULE_PATH_BENEATH, &root, 0),
                    "landlock_add_rule");
    close(root.parent_fd);
    require_success(prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0), "no_new_privs");
    require_success(syscall(SYS_landlock_restrict_self, fd, 0),
                    "landlock_restrict_self");
    close(fd);

    if (argc == 1) {
        // Control runs in a subdirectory of the private copy. Both names
        // remain inside that copy even if the control fails.
        int ok = open("allowed", O_WRONLY | O_CREAT | O_EXCL, 0600);
        require_success(ok, "write inside allowed directory");
        close(ok);
        if (open("../forbidden", O_WRONLY | O_CREAT | O_EXCL, 0600) >= 0 ||
            errno != EACCES) {
            fputs("Expected EACCES in controlled sibling\n", stderr);
            return EXIT_FAILURE;
        }
        puts("WRITE-CONTROL allowed inside denied sibling");
        return EXIT_SUCCESS;
    }

    execvp(argv[1], argv + 1);
    perror("start SBCL");
    return EXIT_FAILURE;
}

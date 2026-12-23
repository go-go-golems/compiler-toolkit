/* A cooperative, word-only guest language. No guest operation accepts an address. */
#include <stdint.h>
#include <stdbool.h>

#define COUNT(a) (sizeof(a) / sizeof((a)[0]))
#define COM1 0x3f8

static void put(uint16_t port, uint8_t byte) {
    __asm__ volatile("outb %0,%1" : : "a"(byte), "Nd"(port));
}
static uint8_t get(uint16_t port) {
    uint8_t byte;
    __asm__ volatile("inb %1,%0" : "=a"(byte) : "Nd"(port));
    return byte;
}
static void serial_init(void) {
    put(COM1 + 1, 0);       /* polling */
    put(COM1 + 3, 0x80);    /* set baud divisor to one */
    put(COM1, 1);
    put(COM1 + 1, 0);
    put(COM1 + 3, 3);       /* eight data bits, no parity, one stop bit */
}
static void text(const char *s) {
    while (*s) {
        while (!(get(COM1 + 5) & 0x20)) {}
        put(COM1, (uint8_t)*s++);
    }
}
static void number(uint32_t n) {
    char digits[11];        /* at most ten decimal digits for uint32_t and a terminator */
    char *p = digits + sizeof digits;
    *--p = 0;
    do {
        *--p = '0' + n % 10;
        n /= 10;
    } while (n);
    text(p);
}

enum Op { SEND, RECEIVE, REVOKE };
enum Outcome { OK, NO_SLOT, WRONG_RIGHT, STALE, FULL, EMPTY };
typedef struct { enum Op op; uint32_t slot, word; } Instruction;
typedef struct { uint32_t generation, value; bool full; } Channel;
typedef struct { Channel *target; enum Op right; uint32_t generation; } Grant;
typedef struct {
    const char *name;
    const Instruction *code;
    uint32_t length, pc;
    const Grant *table;
    uint32_t count, received;
} Task;

static enum Outcome invoke(Task *task, Instruction i) {
    if (i.slot >= task->count) return NO_SLOT;
    const Grant *g = &task->table[i.slot];
    if (g->right != i.op) return WRONG_RIGHT;
    Channel *c = g->target;
    if (g->generation != c->generation) return STALE;
    switch (i.op) {
    case SEND:
        if (c->full) return FULL;
        c->value = i.word;
        c->full = true;
        break;
    case RECEIVE:
        if (!c->full) return EMPTY;
        task->received = c->value;
        c->full = false;
        break;
    case REVOKE:
        c->generation++;
        break;
    }
    return OK;
}

static Channel channel;
static const Grant tx[] = {{&channel, SEND, 0}};
static const Grant rx[] = {{&channel, RECEIVE, 0}, {&channel, REVOKE, 0}};
static const Instruction produce[] = {
    {SEND, 0, 42}, {RECEIVE, 0, 0}, {SEND, 0, 99}
};
static const Instruction consume[] = {
    {RECEIVE, 0, 0}, {REVOKE, 1, 0}, {SEND, 2, 11}
};
static Task tasks[] = {
    {"A", produce, COUNT(produce), 0, tx, COUNT(tx), 0},
    {"B", consume, COUNT(consume), 0, rx, COUNT(rx), 0},
};

static bool run(void) {
    static const char *const ops[] = {"send", "receive", "revoke"};
    static const char *const results[] = {"ok", "no-slot", "wrong-right", "stale", "full", "empty"};
    static const enum Outcome expected[] = {OK, OK, WRONG_RIGHT, OK, STALE, NO_SLOT};
    uint32_t steps = 0;
    bool progress, match = true;
    do {
        progress = false;
        for (uint32_t k = 0; k < COUNT(tasks); ++k) {
            Task *t = &tasks[k];
            if (t->pc >= t->length) continue;
            progress = true;
            Instruction i = t->code[t->pc++];
            enum Outcome outcome = invoke(t, i);
            text(t->name); text(" "); text(ops[i.op]); text(" h="); number(i.slot);
            if (i.op == SEND) { text(" word="); number(i.word); }
            if (i.op == RECEIVE && outcome == OK) { text(" word="); number(t->received); }
            text(" "); text(results[outcome]); text("\n");
            if (steps >= COUNT(expected) || expected[steps] != outcome) match = false;
            ++steps;
        }
    } while (progress);
    text("steps="); number(steps); text(" generation="); number(channel.generation);
    text(" full="); number(channel.full); text("\n");
    return match && steps == COUNT(expected) && tasks[1].received == 42 &&
           channel.generation == 1 && !channel.full && channel.value == 42;
}

void kernel_main(uint32_t magic) {
    serial_init();
    text("Seed i386\n");
    bool passed = magic == 0x2badb002 && run();
    text(passed ? "SEED PASS\n" : "SEED FAIL\n");
    /* isa-debug-exit maps guest n to host status 2*n+1. Avoid ordinary error status 1. */
    uint32_t status = passed ? 0x10 : 0x11;
    __asm__ volatile("outl %0,$0xf4" : : "a"(status));
}

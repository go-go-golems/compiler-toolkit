# Makefile — ctk-c's WASI port of MicroPython built natively (CTK-024): the reference build for the tests (gcc) and the
# timing baselines (gcc -O2, clang -O2), with upstream's py.mk and mkrules.mk, as ports/minimal does.
#
#   make -f apps/c/realworld/micropython/port/Makefile MPTOP=<the release's tree> BUILD=<a directory> [CC=clang] [COPT=-O2]
#
# Run from the port's directory (make -C). Nothing is installed; everything goes to BUILD. The generated headers in
# BUILD/genhdr are upstream's (its Python scripts on the vetted release), which genhdr.ts's are checked against.

MPTOP ?= $(error MPTOP: the MicroPython release's tree)
include $(MPTOP)/py/mkenv.mk

QSTR_DEFS = qstrdefsport.h
MICROPY_ROM_TEXT_COMPRESSION = 0

include $(TOP)/py/py.mk
include $(TOP)/extmod/extmod.mk

INC += -I.
INC += -I$(TOP)
INC += -I$(BUILD)

COPT ?= -O2
CFLAGS += $(INC) -Wall -std=gnu99 $(COPT) $(CFLAGS_EXTRA)
LDFLAGS += $(LDFLAGS_EXTRA)
LIBS = -lm

SRC_C = \
	main.c \
	mphal.c \
	gccollect.c \
	shared/runtime/gchelper_generic.c \
	shared/timeutils/timeutils.c \


OBJ += $(PY_O)
OBJ += $(addprefix $(BUILD)/, $(SRC_C:.c=.o))

all: $(BUILD)/micropython

$(BUILD)/micropython: $(OBJ)
	$(ECHO) "LINK $@"
	$(Q)$(CC) $(LDFLAGS) -o $@ $^ $(LIBS)

include $(TOP)/py/mkrules.mk

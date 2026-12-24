/* ctk-sqlite.c — what apps/sqlite adds to SQLite, in sqlite3.c's own translation unit, since a prepared statement's
   program, its registers and its B-tree keys are private to that file.

   Three entry points, each used from src/database.ts:

     ctk_prepare    a list of bytecode operations in, an ordinary prepared statement out. SQLite adds what it adds to its
                    own programs: Init, Halt, the transaction and the check that the schema has not changed
     ctk_program    the operations of any prepared statement out, SQLite's own plans included
     Native         an operation that calls a function over the statement's registers and goes on at the address it
                    returns (sqlite/ctk-sqlite.patch puts it into the interpreter)

   ctk_column says what SQLite makes of a column's declaration. The rest are the functions that code compiled for Native
   needs from its statement: rows in, rows out, storage. */
#include "sqlite3.c"
#include <stdlib.h>
#include <string.h>

/* the module's interface: under clang and ctk-c, a function exported from the WebAssembly module by its own name */
#define CTK_EXPORT(name) __attribute__((export_name(#name)))

CTK_EXPORT(malloc) void *malloc(size_t);
CTK_EXPORT(free) void free(void *);
CTK_EXPORT(sqlite3_open) int sqlite3_open(const char *, sqlite3 **);
CTK_EXPORT(sqlite3_close) int sqlite3_close(sqlite3 *);
CTK_EXPORT(sqlite3_exec) int sqlite3_exec(sqlite3 *, const char *, int (*)(void *, int, char **, char **), void *, char **);
CTK_EXPORT(sqlite3_prepare_v2) int sqlite3_prepare_v2(sqlite3 *, const char *, int, sqlite3_stmt **, const char **);
CTK_EXPORT(sqlite3_step) int sqlite3_step(sqlite3_stmt *);
CTK_EXPORT(sqlite3_reset) int sqlite3_reset(sqlite3_stmt *);
CTK_EXPORT(sqlite3_finalize) int sqlite3_finalize(sqlite3_stmt *);
CTK_EXPORT(sqlite3_errmsg) const char *sqlite3_errmsg(sqlite3 *);
CTK_EXPORT(sqlite3_column_count) int sqlite3_column_count(sqlite3_stmt *);
CTK_EXPORT(sqlite3_column_name) const char *sqlite3_column_name(sqlite3_stmt *, int);
CTK_EXPORT(sqlite3_column_type) int sqlite3_column_type(sqlite3_stmt *, int);
CTK_EXPORT(sqlite3_column_int64) sqlite3_int64 sqlite3_column_int64(sqlite3_stmt *, int);
CTK_EXPORT(sqlite3_column_double) double sqlite3_column_double(sqlite3_stmt *, int);
CTK_EXPORT(sqlite3_column_text) const unsigned char *sqlite3_column_text(sqlite3_stmt *, int);
CTK_EXPORT(sqlite3_column_blob) const void *sqlite3_column_blob(sqlite3_stmt *, int);
CTK_EXPORT(sqlite3_column_bytes) int sqlite3_column_bytes(sqlite3_stmt *, int);

/* What a column of a table in the main database is to SQLite: the letter of the type it prefers, 256 if the column is the
   rowid, 512 if it is compared by a collation of its own. The declaration alone does not say so: INTEGER PRIMARY KEY DESC
   is not the rowid, and ANY means one thing in a STRICT table and another one elsewhere. */
CTK_EXPORT(ctk_column) int ctk_column(sqlite3 *db, const char *name, int i) {
  Table *table = sqlite3FindTable(db, name, "main");
  const char *collation;
  if (!table || i < 0 || i >= table->nCol) return 0;
  collation = sqlite3ColumnColl(&table->aCol[i]);
  return (unsigned char)table->aCol[i].affinity | (i == table->iPKey ? 256 : 0) |
         (collation && sqlite3_stricmp(collation, "BINARY") ? 512 : 0);
}

/* ---------------------------------------------------------------- a program in */

/* One operation, as src/database.ts writes and reads it: seven 32-bit words. `kind` says what p4 is. */
typedef struct CtkOp { int op, p1, p2, p3, kind, p4, p5; } CtkOp;
enum {
  CTK_NONE,
  CTK_INT,    /* a number */
  CTK_KEY,    /* how many columns make the key of a B-tree, compared as they are and sorted upwards */
  CTK_INDEX,  /* in: an index of the database, named at this offset of `text` */
  CTK_TABLE,  /* in: a table of the database, named at this offset of `text` */
  CTK_TEXT,   /* a text, in: at this offset of `text`, out: ctk_p4text has it */
  CTK_CODE,   /* in: the function a Native operation calls, its place in the function table */
  CTK_OTHER,  /* out: anything else, such as a comparison by a collation of its own */
};

/* Fill in what OpenRead needs to know about a table or index of the main database: its root page, and its key or its
   width. Returns the table. */
static Table *ctkOpen(Parse *s, Vdbe *v, int addr, int kind, const char *name) {
  sqlite3 *db = s->db;
  Index *index = kind == CTK_INDEX ? sqlite3FindIndex(db, name, "main") : 0;
  Table *table = kind == CTK_INDEX ? index ? index->pTable : 0 : sqlite3FindTable(db, name, "main");
  if (!table || !IsOrdinaryTable(table)) {
    sqlite3ErrorMsg(s, "no such %s: %s", kind == CTK_INDEX ? "index" : "table", name);
    return 0;
  }
  if (!index && !HasRowid(table)) index = sqlite3PrimaryKeyIndex(table);  /* the table is its primary key's index */
  sqlite3CodeVerifySchema(s, 0);
  v->aOp[addr].p3 = 0;
  if (index) {
    v->aOp[addr].p2 = index->tnum;
    sqlite3VdbeSetP4KeyInfo(s, index);
  } else {
    v->aOp[addr].p2 = table->tnum;
    sqlite3VdbeChangeP4(v, addr, SQLITE_INT_TO_PTR(table->nNVCol), P4_INT32);
  }
  return table;
}
/* A row written before ALTER TABLE added a column does not have it. Give the operation that reads it the default. */
static void ctkDefault(Vdbe *v, Table *table, int at) {
  int column = HasRowid(table) ? at : sqlite3PrimaryKeyIndex(table)->aiColumn[at];
  if (column >= 0 && table->aCol[column].iDflt) columnDefaultUncommonCase(v, table, &table->aCol[column]);
}

/* A prepared statement made of the n operations at `a`. Operation i becomes instruction i + 1, after Init. A jump's p2
   is an index into `a`. `names` holds nCol result column names, each with its zero. NULL and an error message if a table
   is missing. Nothing checks the program itself: SQLite trusts its bytecode, and src/vdbe.ts has a checker. */
CTK_EXPORT(ctk_prepare)
sqlite3_stmt *ctk_prepare(sqlite3 *db, const CtkOp *a, int n, const char *text, int nMem, int nTab, int nCol,
                          const char *names, const char *title) {
  Parse s;
  Vdbe *v;
  sqlite3_stmt *out = 0;
  Table **tables = sqlite3DbMallocZero(db, ((u64)nTab + 1) * sizeof *tables);  /* by cursor */
  int i;
  sqlite3_mutex_enter(db->mutex);
  sqlite3BtreeEnterAll(db);
  sqlite3ParseObjectInit(&s, db);
  sqlite3ReadSchema(&s);
  v = s.nErr || !tables ? 0 : sqlite3GetVdbe(&s);
  for (i = 0; v && i < n && s.nErr == 0; i++) {
    const CtkOp *o = &a[i];
    int jump = (sqlite3OpcodeProperty[o->op] & OPFLG_JUMP) != 0;
    int addr = sqlite3VdbeAddOp3(v, o->op, o->p1, o->p2 + jump, o->p3);
    switch (o->kind) {
      case CTK_INT: sqlite3VdbeChangeP4(v, addr, SQLITE_INT_TO_PTR(o->p4), P4_INT32); break;
      case CTK_KEY: {
        KeyInfo *key = sqlite3KeyInfoAlloc(db, o->p4, 0);
        if (key) sqlite3VdbeAppendP4(v, key, P4_KEYINFO);
        break;
      }
      case CTK_TEXT: sqlite3VdbeChangeP4(v, addr, text + o->p4, P4_TRANSIENT); break;
      case CTK_CODE: v->aOp[addr].p4.p = SQLITE_INT_TO_PTR(o->p4); break;
      case CTK_INDEX: ctkOpen(&s, v, addr, o->kind, text + o->p4); break;
      case CTK_TABLE: tables[o->p1] = ctkOpen(&s, v, addr, o->kind, text + o->p4); break;
    }
    if (o->op == OP_Column && tables[o->p1]) ctkDefault(v, tables[o->p1], o->p2);
    sqlite3VdbeChangeP5(v, (u16)o->p5);
  }
  if (v && s.nErr == 0) {
    s.nMem = nMem;
    s.nTab = nTab;
    sqlite3VdbeSetNumCols(v, nCol);
    for (i = 0; i < nCol; i++) {
      sqlite3VdbeSetColName(v, i, COLNAME_NAME, names, SQLITE_TRANSIENT);
      names += strlen(names) + 1;
    }
    sqlite3VdbeSetSql(v, title, sqlite3Strlen30(title), 0);
    sqlite3FinishCoding(&s);
  }
  if (s.nErr) {
    sqlite3ErrorWithMsg(db, s.rc ? s.rc : SQLITE_ERROR, "%s", s.zErrMsg ? s.zErrMsg : "the program could not be prepared");
    if (s.pVdbe) sqlite3VdbeFinalize(s.pVdbe);
  } else {
    sqlite3Error(db, SQLITE_OK);
    out = (sqlite3_stmt *)s.pVdbe;
  }
  sqlite3DbFree(db, s.zErrMsg);
  sqlite3DbFree(db, tables);
  sqlite3ParseObjectReset(&s);
  sqlite3BtreeLeaveAll(db);
  sqlite3_mutex_leave(db->mutex);
  return out;
}

/* ---------------------------------------------------------------- a program out */

static int ctkPlainKey(const KeyInfo *key) {
  int i;
  for (i = 0; i < key->nKeyField; i++)
    if (!sqlite3IsBinary(key->aColl[i]) || key->aSortFlags && key->aSortFlags[i]) return 0;
  return 1;
}
/* The text of operation i's p4: a constant, the types to convert to, or an aggregate function's name. */
CTK_EXPORT(ctk_p4text)
const char *ctk_p4text(sqlite3_stmt *st, int i) {
  const Op *o = &((const Vdbe *)st)->aOp[i];
  switch (o->p4type) {
    case P4_FUNCDEF: return o->p4.pFunc->zName;
    case P4_FUNCCTX: return o->p4.pCtx->pFunc->zName;
    case P4_STATIC: case P4_DYNAMIC: case P4_TRANSIENT:
      if (o->opcode == OP_Affinity || o->opcode == OP_MakeRecord || o->opcode == OP_String8 || o->opcode == OP_String)
        return o->p4.z;
  }
  return 0;
}
/* Copy up to `most` operations of a statement to `out`; how many it has. */
CTK_EXPORT(ctk_program)
int ctk_program(sqlite3_stmt *st, CtkOp *out, int most) {
  const Vdbe *v = (const Vdbe *)st;
  int i;
  for (i = 0; i < v->nOp && i < most; i++) {
    const Op *o = &v->aOp[i];
    CtkOp x = { o->opcode, o->p1, o->p2, o->p3, CTK_OTHER, 0, o->p5 };
    switch (o->p4type) {
      case P4_INT32: x.kind = CTK_INT; x.p4 = o->p4.i; break;
      case P4_KEYINFO: if (ctkPlainKey(o->p4.pKeyInfo)) { x.kind = CTK_KEY; x.p4 = o->p4.pKeyInfo->nKeyField; } break;
      case P4_COLLSEQ: if (sqlite3IsBinary(o->p4.pColl)) x.kind = CTK_NONE; break;
      case P4_NOTUSED: if (!o->p4.p) { x.kind = CTK_NONE; break; } /* fall through: the same number as P4_TRANSIENT */
      default: if (ctk_p4text(st, i)) x.kind = CTK_TEXT; break;
    }
    out[i] = x;
  }
  return v->nOp;
}

/* The operations' names and whether p2 is a jump, read from this build: SQLite numbers them anew in every release. */
CTK_EXPORT(ctk_opname)
const char *ctk_opname(int op) {
  if (op == OP_Abortable) return "Native";
  return op >= 0 && op <= OP_Explain ? sqlite3OpcodeName(op) : 0;
}
CTK_EXPORT(ctk_opjumps)
int ctk_opjumps(int op) { return op >= 0 && op <= OP_Explain && (sqlite3OpcodeProperty[op] & OPFLG_JUMP) != 0; }

/* Give a Native operation another function, also while it runs. */
CTK_EXPORT(ctk_patch)
void ctk_patch(sqlite3_stmt *st, int addr, int fn) { ((Vdbe *)st)->aOp[addr].p4.p = SQLITE_INT_TO_PTR(fn); }

/* ---------------------------------------------------------------- what compiled code needs

   Rows enter and leave through registers, so everything around the compiled part is ordinary bytecode: transactions,
   tables, indexes and result rows. Inside, a value is a small number, its place in the list of different values seen. A
   rule or a join only moves values around, so every value there can be is known once the tables have been read.

   The state is a pointer value in a register of the statement. SQLite frees it with the register, when the statement is
   reset. src/compile.ts reads and writes the fields whose offsets are given. Where memory runs out, the module traps. */

/* A relation: n rows of `arity` numbers. */
typedef struct CtkRel { int *rows; int n, cap, arity; } CtkRel;
/* Storage that lives as long as the state. The bytes follow. */
typedef struct CtkBlock { struct CtkBlock *next; i64 align[]; } CtkBlock;
/* A set of rows, open addressing: a slot is free if its first number is negative. */
typedef struct CtkSet { int *slots; int mask, n, arity; struct CtkSet *next; } CtkSet;

typedef struct CtkFrame {
  int distinct;       /*  0: how many different values there are */
  int answer;         /*  4: the relation to hand out */
  int next;           /*  8: its next row */
  int nRel;           /* 12 */
  CtkRel *rel;        /* 16: relation i is at rel + 16 i: rows, n, cap, arity */
  CtkBlock *blocks;
  CtkSet *sets;
  Mem *values;        /* the different values, by number */
  int capValues;
  int *hash;          /* open addressing: a value's number + 1, 0 if free */
  int nHash;
  sqlite3 *db;
} CtkFrame;

static void *ctkGot(void *p) {
  if (!p) __builtin_trap();
  return p;
}
static void ctkFrameFree(void *p) {
  CtkFrame *f = p;
  int i;
  for (i = 0; i < f->nRel; i++) free(f->rel[i].rows);
  free(f->rel);
  while (f->sets) { CtkSet *s = f->sets; f->sets = s->next; free(s->slots); free(s); }
  while (f->blocks) { CtkBlock *b = f->blocks; f->blocks = b->next; free(b); }
  for (i = 0; i < f->distinct; i++) sqlite3VdbeMemRelease(&f->values[i]);
  free(f->values);
  free(f->hash);
  free(f);
}
/* every Native operation of a program names the state's register in p3 */
static CtkFrame *ctkFrame(Vdbe *v, const Op *o) { return (CtkFrame *)v->aMem[o->p3].z; }

/* Native P1 P3: start with an empty state of P1 relations in register P3. */
CTK_EXPORT(ctk_begin)
int ctk_begin(Vdbe *v, int pc) {
  const Op *o = &v->aOp[pc];
  CtkFrame *f = ctkGot(calloc(1, sizeof *f));
  f->db = v->db;
  f->nRel = o->p1;
  f->rel = ctkGot(calloc((size_t)f->nRel, sizeof(CtkRel)));
  f->nHash = 1024;
  f->hash = ctkGot(calloc((size_t)f->nHash, sizeof(int)));
  sqlite3VdbeMemSetPointer(&v->aMem[o->p3], f, "ctk", ctkFrameFree);
  return pc + 1;
}
CTK_EXPORT(ctk_frame)
CtkFrame *ctk_frame(Vdbe *v, int pc) { return ctkFrame(v, &v->aOp[pc]); }

/* Room for more rows. */
CTK_EXPORT(ctk_more)
void ctk_more(CtkRel *r) {
  r->cap = r->cap ? r->cap * 2 : 1024;
  r->rows = ctkGot(realloc(r->rows, (size_t)r->cap * (size_t)r->arity * sizeof(int)));
}
/* Zeroed storage that lives as long as the state. */
CTK_EXPORT(ctk_zero)
void *ctk_zero(CtkFrame *f, size_t bytes) {
  CtkBlock *b = ctkGot(calloc(1, sizeof *b + bytes));
  b->next = f->blocks;
  f->blocks = b;
  return b->align;
}

/* 1 and 1.0 are equal, to a comparison and to a B-tree, so they have one number here. */
static int ctkWhole(const Mem *m) { return (m->flags & MEM_Real) != 0 && m->u.r >= -9e18 && m->u.r <= 9e18 && m->u.r == (double)(i64)m->u.r; }
static u32 ctkHash(const Mem *m) {
  u64 x = 0;
  if (m->flags & (MEM_Str | MEM_Blob)) {
    u32 h = 2166136261u;
    int i;
    for (i = 0; i < m->n; i++) h = (h ^ (u8)m->z[i]) * 16777619u;
    return h ^ h >> 15;
  }
  if (m->flags & MEM_Int) x = (u64)m->u.i;
  else if (ctkWhole(m)) x = (u64)(i64)m->u.r;
  else if (m->flags & MEM_Real) memcpy(&x, &m->u.r, sizeof x);
  return (u32)((x * 0x9E3779B97F4A7C15ull) >> 32);
}
static int ctkSame(const Mem *a, const Mem *b) {
  const int types = MEM_Int | MEM_Real | MEM_Str | MEM_Blob | MEM_Null;
  if ((a->flags & types) != (b->flags & types))
    return a->flags & MEM_Int && ctkWhole(b) ? a->u.i == (i64)b->u.r : b->flags & MEM_Int && ctkWhole(a) && b->u.i == (i64)a->u.r;
  if (a->flags & MEM_Int) return a->u.i == b->u.i;
  if (a->flags & MEM_Real) return a->u.r == b->u.r;
  if (a->flags & (MEM_Str | MEM_Blob)) return a->n == b->n && memcmp(a->z, b->z, (size_t)a->n) == 0;
  return 1;
}
/* A value's number, a new one if it was not seen before. The number gives back the value as it was seen first. If it was
   seen as an integer and as a real, that would be wrong for one of them: `eSubtype`, unused in here, says so. */
static int ctkNumber(CtkFrame *f, const Mem *m) {
  u32 h;
  int i;
  for (h = ctkHash(m); (i = f->hash[h & (u32)(f->nHash - 1)]) != 0; h++) {
    Mem *known = &f->values[i - 1];
    if (!ctkSame(known, m)) continue;
    if ((known->flags ^ m->flags) & MEM_Int) known->eSubtype = 1;
    return i - 1;
  }
  if (f->distinct == f->capValues) {
    f->capValues = f->capValues ? f->capValues * 2 : 256;
    f->values = ctkGot(realloc(f->values, (size_t)f->capValues * sizeof(Mem)));
  }
  sqlite3VdbeMemInit(&f->values[f->distinct], f->db, MEM_Null);
  sqlite3VdbeMemCopy(&f->values[f->distinct], m);
  f->values[f->distinct].eSubtype = 0;
  f->hash[h & (u32)(f->nHash - 1)] = ++f->distinct;
  if (f->distinct * 2 > f->nHash) {
    free(f->hash);
    f->nHash *= 2;
    f->hash = ctkGot(calloc((size_t)f->nHash, sizeof(int)));
    for (i = 0; i < f->distinct; i++) {
      for (h = ctkHash(&f->values[i]); f->hash[h & (u32)(f->nHash - 1)]; h++);
      f->hash[h & (u32)(f->nHash - 1)] = i + 1;
    }
  }
  return f->distinct - 1;
}
/* The number of an integer that compiled code worked out, such as a count. */
CTK_EXPORT(ctk_number)
int ctk_number(CtkFrame *f, int x) {
  Mem m;
  sqlite3VdbeMemInit(&m, f->db, MEM_Int);
  m.u.i = x;
  return ctkNumber(f, &m);
}

/* Native P1 P2 P3 P5: add the row in the P5 registers from P1 to relation P2. */
CTK_EXPORT(ctk_take)
int ctk_take(Vdbe *v, int pc) {
  const Op *o = &v->aOp[pc];
  CtkFrame *f = ctkFrame(v, o);
  CtkRel *r = &f->rel[o->p2];
  int i, *to;
  r->arity = o->p5;
  if (r->n == r->cap) ctk_more(r);
  to = r->rows + (size_t)r->n++ * (size_t)r->arity;
  for (i = 0; i < r->arity; i++) to[i] = ctkNumber(f, &v->aMem[o->p1 + i]);
  return pc + 1;
}
/* Native P1 P2 P3: put the next row of the answer into the registers from P1, or go to P2 if there is none. P2 is an
   address of the finished program here, since SQLite does not know that Native jumps. */
CTK_EXPORT(ctk_give)
int ctk_give(Vdbe *v, int pc) {
  const Op *o = &v->aOp[pc];
  CtkFrame *f = ctkFrame(v, o);
  const CtkRel *r = &f->rel[f->answer];
  const int *from;
  int i;
  if (f->next >= r->n) return o->p2;
  from = r->rows + (size_t)f->next++ * (size_t)r->arity;
  for (i = 0; i < r->arity; i++) {
    const Mem *x = &f->values[from[i]];
    if (x->eSubtype) {
      sqlite3VdbeError(v, "compiled code cannot tell %lld from %lld.0, and this data has both",
                       x->flags & MEM_Int ? x->u.i : (i64)x->u.r, x->flags & MEM_Int ? x->u.i : (i64)x->u.r);
      return -1;
    }
    sqlite3VdbeMemShallowCopy(&v->aMem[o->p1 + i], x, MEM_Static);
  }
  return pc + 1;
}
/* Native P1 P3: put the number of answers into register P1. */
CTK_EXPORT(ctk_count)
int ctk_count(Vdbe *v, int pc) {
  const Op *o = &v->aOp[pc];
  const CtkFrame *f = ctkFrame(v, o);
  sqlite3VdbeMemSetInt64(&v->aMem[o->p1], f->rel[f->answer].n);
  return pc + 1;
}

/* A relation's rows grouped by one column. col[0] is that column, and the rows are written with their columns in the
   order of col. The result points at start: the rows of key k are start[k] up to start[k + 1], counted from the first
   row, which follows start's distinct + 2 numbers. Rows with the same key keep their order. */
CTK_EXPORT(ctk_index)
int *ctk_index(CtkFrame *f, int rel, const int *col, int arity) {
  const CtkRel *r = &f->rel[rel];
  int distinct = f->distinct, i, j;
  int *start = ctk_zero(f, ((size_t)distinct + 2 + (size_t)r->n * (size_t)arity) * sizeof(int)), *rows = start + distinct + 2;
  /* a counting sort: counts two places up, their sums, and each key's sum moved along as its rows are placed */
  for (i = 0; i < r->n; i++) start[r->rows[i * r->arity + col[0]] + 2]++;
  for (i = 0; i < distinct; i++) start[i + 2] += start[i + 1];
  for (i = 0; i < r->n; i++) {
    const int *row = r->rows + i * r->arity;
    int at = start[row[col[0]] + 1]++;
    for (j = 0; j < arity; j++) rows[at * arity + j] = row[col[j]];
  }
  return start;
}

static u32 ctkMix(const int *row, int n) {
  u32 h = 0;
  while (n--) { h = (h ^ (u32)*row++) * 0x9E3779B1u; h ^= h >> 15; }
  return h;
}
static int *ctkSlots(int count, int arity) {
  size_t bytes = (size_t)count * (size_t)arity * sizeof(int);
  return memset(ctkGot(malloc(bytes)), 255, bytes);
}
CTK_EXPORT(ctk_set)
CtkSet *ctk_set(CtkFrame *f, int arity) {
  CtkSet *s = ctkGot(malloc(sizeof *s));
  s->next = f->sets;
  f->sets = s;
  s->arity = arity;
  s->n = 0;
  s->mask = 1023;
  s->slots = ctkSlots(1024, arity);
  return s;
}
/* 1 if the row is not in the set. With add, it is afterwards. */
CTK_EXPORT(ctk_set_add)
int ctk_set_add(CtkSet *s, const int *row, int add) {
  int n = s->arity, i;
  u32 k;
  for (k = ctkMix(row, n);; k++) {
    const int *slot = s->slots + (size_t)(k & (u32)s->mask) * (size_t)n;
    if (slot[0] < 0) break;
    for (i = 0; i < n && slot[i] == row[i]; i++);
    if (i == n) return 0;
  }
  if (!add) return 1;
  memcpy(s->slots + (size_t)(k & (u32)s->mask) * (size_t)n, row, (size_t)n * sizeof(int));
  if (++s->n * 2 > s->mask) {
    int old = s->mask + 1, *from = s->slots;
    s->mask = old * 2 - 1;
    s->slots = ctkSlots(old * 2, n);
    for (i = 0; i < old; i++) {
      const int *moved = from + (size_t)i * (size_t)n;
      if (moved[0] < 0) continue;
      for (k = ctkMix(moved, n); s->slots[(size_t)(k & (u32)s->mask) * (size_t)n] >= 0; k++);
      memcpy(s->slots + (size_t)(k & (u32)s->mask) * (size_t)n, moved, (size_t)n * sizeof(int));
    }
    free(from);
  }
  return 1;
}

/* ---------------------------------------------------------------- running a statement to its end */

/* How many rows the statement gives, or a negated error code. `sum`, if given, gets a checksum of the rows that does not
   depend on their order, so that two statements can be compared without copying their rows out. */
CTK_EXPORT(ctk_drain)
int ctk_drain(sqlite3_stmt *st, u64 *sum) {
  int n = 0, rc, i, k, cols = sqlite3_column_count(st);
  if (sum) *sum = 0;
  while ((rc = sqlite3_step(st)) == SQLITE_ROW) {
    n++;
    if (sum) {
      u64 h = 14695981039346656037ull;
      for (i = 0; i < cols; i++) {
        int type = sqlite3_column_type(st, i), size = 0;
        i64 x = 0;
        const u8 *p = 0;
        if (type == SQLITE_INTEGER) { x = sqlite3_column_int64(st, i); p = (const u8 *)&x; size = sizeof x; }
        else if (type != SQLITE_NULL) { p = sqlite3_column_text(st, i); size = sqlite3_column_bytes(st, i); }
        h = (h ^ (u64)type) * 1099511628211ull;
        for (k = 0; k < size; k++) h = (h ^ p[k]) * 1099511628211ull;
      }
      h ^= h >> 29; h *= 0xBF58476D1CE4E5B9ull; h ^= h >> 32;
      *sum += h;
    }
  }
  sqlite3_reset(st);
  return rc == SQLITE_DONE ? n : -rc;
}

// lib/os5.js — OS-5 "Keys": OS-4 with authority held only as handles. A handle is an index into the process's own
// table; the entry holds a kernel object and a rights mask. Handles can be attenuated (a copy with fewer rights),
// passed in messages (a contract field of type 'handle'), and revoked through a caretaker or a membrane. For
// comparison, the same kernel can also run in an "ambient" mode with access control lists: files opened by name,
// checked against the identity of the process asking. Chapter 10 builds it.
//
//   const { Keys, R } = require('book:lib/os5');
//   const k = new Keys();
//   const bill = k.file('/sysx/bill', 'ada 3\n', { compiler: 'rw' });
//   k.spawn('compiler', src, { keys: [k.key(ep, R.SERVE), k.key(bill, R.WRITE)] });
//
// Guest interface, module "key" (as well as OS-4's "ipc"):
//   read(h, buf, n) → n        needs READ      write(h, buf, n) → n     needs WRITE; a key without READ appends
//   dup(h, rights) → h2        needs DUP; the copy has rights ∩ the original's: attenuation, never amplification
//   drop(h) → 0                revoke(h) → 0   h must be a gate (from a caretaker or a membrane)
//   open(path, len, rights) → h   only for processes spawned with { ambient: true }: the ACL world
// Errors: −9 EBADF (no such handle, or revoked), −13 EACCES (the handle or the ACL lacks the right).
const { Postbox, contract, ERR } = require('book:lib/os4');

const R = { READ: 1, WRITE: 2, SEND: 4, SERVE: 8, DUP: 16, XFER: 32, TRUNC: 64 };
R.ALL = R.READ | R.WRITE | R.SEND | R.SERVE | R.DUP | R.XFER;
const names = (r) => Object.entries(R).filter(([k, v]) => k !== 'ALL' && k !== 'TRUNC' && r & v).map(([k]) => k.toLowerCase()).join('+') || 'none';
const te = new TextEncoder(), td = new TextDecoder();

class Keys extends Postbox {
  constructor(opts) {
    super(opts);
    this.files = new Map(); this.objects = [];
    this.layers.push((p) => this.keyImports(p));
    this.stats = { checks: 0, denied: 0, revoked: 0, transferred: 0 };
    this.audit = [];                  // every authority check: { proc, op, what, need, have, result }
  }
  // kernel objects
  file(name, text = '', acl = {}) { const f = { kind: 'file', id: this.objects.length, name, data: te.encode(text), acl, version: 0 }; this.objects.push(f); this.files.set(name, f); return f; }
  text(name) { return td.decode(this.files.get(name).data); }
  object(ep) { if (!ep.kind) { ep.kind = 'endpoint'; ep.version = 0; this.objects.push(ep); } return ep; }
  // a key: what a handle-table entry holds. `via`: the gates (caretakers, membranes) it was obtained through.
  key(obj, rights, via = []) {
    if (obj.kind === undefined) this.object(obj);
    const e = { obj, rights, via: via.slice(), version: obj.version, off: 0 };
    if (obj.kind === 'endpoint') { e.ep = obj; e.role = rights & R.SERVE ? 'serve' : 'send'; e.state = obj.contract ? obj.contract.start : null; }
    return e;
  }
  // a caretaker: a gate that can be shut. Keys made through it stop working when it is revoked (Redell, via Miller).
  caretaker(label = 'caretaker') { const g = { kind: 'gate', label, open: true, membrane: false }; this.objects.push(g); return g; }
  // a membrane: a gate that also wraps every key that passes through a channel it guards, in either direction
  membrane(label = 'membrane') { const g = this.caretaker(label); g.membrane = true; return g; }
  revoke(g) { g.open = false; this.stats.revoked++; }
  revokeAll(obj) { obj.version++; }           // EROS: bump the object's version; every older key is dead
  live(e) { return e && e.version === e.obj.version && e.via.every((g) => g.open); }

  spawn(name, src, opts = {}) {
    const keys = opts.keys || [];
    const p = super.spawn(name, src, { ...opts, handles: [] });
    p.handles = keys.map((e) => ({ ...e, via: e.via.slice() }));
    p.principal = opts.principal || name; p.ambient = !!opts.ambient;
    return p;
  }
  // OS-4 asks for a channel through here: check the entry is a live endpoint key with the right
  handle(p, h, use) {
    const e = p.handles[h], need = use === 'serve' ? R.SERVE : use === 'send' ? R.SEND : 0; this.stats.checks++;
    const r = !e || !this.live(e) || !e.ep ? ERR.EBADF : (e.rights & need) !== need ? ERR.EACCES : 0;
    this.note(p, use, h, e, need, r);
    return r ? this.deny(p, r) : e;
  }
  deny(p, code) { this.stats.denied++; return code; }
  record(a) { this.audit.push(a); if (this.onAudit) this.onAudit(a, this); }
  entry(p, h, need, op = 'use') {
    const e = p.handles[h]; this.stats.checks++;
    const r = !e || !this.live(e) ? ERR.EBADF : (e.rights & need) !== need ? ERR.EACCES : 0;
    this.note(p, op, h, e, need, r);
    return r ? this.deny(p, r) : e;
  }
  note(p, op, h, e, need, result) {
    this.record({ proc: p.name, op, what: e ? `key ${h}: ${e.obj.name || e.obj.label || e.obj.kind}` : `key ${h}: none`, need: names(need), have: e ? (this.live(e) ? names(e.rights) : 'revoked') : 'nothing', result });
  }
  // Handle fields: lifting translates the sender's index into its key (which must allow XFER) and keeps the key in
  // the message; lowering installs a copy in the receiver's table, wrapped by every membrane the channel passes
  // through, and writes the receiver's new index into the copied message.
  liftFields(p, ch, msg) {
    msg.keys = [];
    let at = 4; const dv = new DataView(msg.raw.buffer);
    for (const f of msg.type.fields) {
      if (f === 'handle') {
        const h = dv.getInt32(at, true), e = p.handles[h];
        const r = !e || !this.live(e) ? ERR.EBADF : !(e.rights & R.XFER) ? ERR.EACCES : 0;
        this.stats.checks++; this.note(p, 'pass', h, e, R.XFER, r);
        if (r) return r;
        msg.keys.push({ at, key: e });
      }
      at += f === 'bytes' ? 0 : 4;
    }
    return 0;
  }
  lowerFields(r, msg, buf) {
    const dv = new DataView(r.m.memory.buffer, r.m.memory.byteOffset);
    for (const { at, key } of msg.keys || []) {
      const wraps = msg.via.filter((g) => g.membrane);
      const e = { ...key, via: [...key.via, ...wraps.filter((g) => !key.via.includes(g))] };
      r.handles.push(e); this.stats.transferred++;
      dv.setInt32(buf + at, r.handles.length - 1, true);
    }
  }
  keyImports(p) {
    const k = this, mem = () => p.m.memory;
    const counted = (f) => (...a) => { k.counters.ipc++; return f(...a.slice(0, -1)); };
    const key = {
      read: counted((h, buf, n) => {
        const e = k.entry(p, h, R.READ, 'read'); if (typeof e === 'number') return e;
        if (e.obj.kind !== 'file') return ERR.EINVAL;
        const bytes = e.obj.data.subarray(e.off, e.off + n);
        if ((buf >>> 0) + bytes.length > mem().length) return ERR.EFAULT;
        mem().set(bytes, buf); k.copied(p, bytes.length); e.off += bytes.length; return bytes.length;
      }),
      write: counted((h, buf, n) => {
        const e = k.entry(p, h, R.WRITE, 'write'); if (typeof e === 'number') return e;
        if (e.obj.kind !== 'file') return ERR.EINVAL;
        if ((buf >>> 0) + n > mem().length) return ERR.EFAULT;
        const bytes = mem().slice(buf, buf + n); k.copied(p, n);
        const f = e.obj, at = e.rights & R.READ ? e.off : f.data.length;     // a key without READ only appends
        const end = at + n, g = new Uint8Array(Math.max(f.data.length, end));
        g.set(f.data); g.set(bytes, at); f.data = g; e.off = end; return n;
      }),
      dup: counted((h, rights) => {
        const e = k.entry(p, h, R.DUP, 'dup'); if (typeof e === 'number') return e;
        p.handles.push({ ...e, rights: e.rights & rights, via: e.via.slice(), off: 0 }); return p.handles.length - 1;
      }),
      drop: counted((h) => { if (!p.handles[h]) return ERR.EBADF; p.handles[h] = null; return 0; }),
      revoke: counted((h) => {
        const e = p.handles[h]; if (!e || e.obj.kind !== 'gate') return ERR.EBADF;
        k.revoke(e.obj); return 0;
      }),
    };
    // the ACL world: name a file by path; the kernel checks the file's list against who is asking. A server that
    // is handling a request asks with two identities, its own and its caller's, as Tymshare's compiler did.
    if (p.extra.ambient) key.open = counted((ptr, len, rights) => {   // eslint-disable-line
      ptr >>>= 0; if (ptr + len > mem().length) return ERR.EFAULT;
      const path = td.decode(mem().slice(ptr, ptr + len)); k.copied(p, len);
      const f = k.files.get(path); if (!f) return -2;
      const who = [p.principal, ...(p.replyTo ? [p.replyTo.proc.principal] : [])];
      const allowed = who.map((w) => f.acl[w] || '').join('');
      const want = (rights & R.READ ? 'r' : '') + (rights & R.WRITE ? 'w' : '');
      k.stats.checks++;
      const ok = [...want].every((c) => allowed.includes(c));
      k.record({ proc: p.name, op: 'open', what: path, need: want, have: who.map((w) => `${w}:${f.acl[w] || '-'}`).join(' '), result: ok ? 0 : ERR.EACCES });
      if (!ok) return k.deny(p, ERR.EACCES);
      if (rights & R.TRUNC) f.data = new Uint8Array(0);
      const e = k.key(f, rights & (R.READ | R.WRITE)); e.off = rights & R.TRUNC || !(rights & R.WRITE) ? 0 : f.data.length;
      e.via = []; p.handles.push(e); return p.handles.length - 1;
    });
    return { key };
  }
}

module.exports = { Keys, R, names, contract, ERR };

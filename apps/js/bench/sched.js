// sched: a small task scheduler in the style of Richards: tasks of three kinds made by constructors, their methods on
// prototypes, packets passed between them in linked lists, a scheduler object that picks the next runnable task. The
// work is property loads and stores on a few shapes, method calls through prototypes, and globals read as constants.
var KIND_WORK = 0;
var KIND_HANDLER = 1;
var KIND_SINK = 2;
function Packet(link, id, kind) {
  this.link = link;
  this.id = id;
  this.kind = kind;
  this.value = 0;
}
Packet.prototype.append = function (queue) {
  this.link = null;
  if (queue === null) return this;
  let p = queue;
  while (p.link !== null) p = p.link;
  p.link = this;
  return queue;
};
function Task(id, next, queue, kind) {
  this.id = id;
  this.next = next;
  this.queue = queue;
  this.kind = kind;
  this.count = 0;
  this.state = 0;
}
Task.prototype.ready = function () {
  return this.queue !== null;
};
Task.prototype.take = function () {
  const p = this.queue;
  this.queue = p.link;
  return p;
};
function Worker(id, next, queue) {
  Task.call(this, id, next, queue, KIND_WORK);
  this.dest = 1;
}
Worker.prototype = Object.create(Task.prototype);
Worker.prototype.run = function (s) {
  const p = this.take();
  this.count++;
  this.dest = this.dest === 1 ? 2 : 1;
  p.value = (p.value + this.count) & 0xffff;
  p.id = this.dest;
  return s.send(p);
};
function Handler(id, next, queue) {
  Task.call(this, id, next, queue, KIND_HANDLER);
  this.total = 0;
}
Handler.prototype = Object.create(Task.prototype);
Handler.prototype.run = function (s) {
  const p = this.take();
  this.count++;
  this.total = (this.total + p.value) | 0;
  p.id = 3;
  return s.send(p);
};
function Sink(id, next, queue) {
  Task.call(this, id, next, queue, KIND_SINK);
  this.seen = 0;
}
Sink.prototype = Object.create(Task.prototype);
Sink.prototype.run = function (s) {
  const p = this.take();
  this.count++;
  this.seen = (this.seen + p.value + p.kind) | 0;
  p.id = 0;
  return s.send(p);
};
function Scheduler() {
  this.tasks = [];
  this.current = null;
  this.sent = 0;
}
Scheduler.prototype.add = function (t) {
  this.tasks.push(t);
  this.current = t;
};
Scheduler.prototype.send = function (p) {
  const t = this.tasks[p.id];
  this.sent++;
  t.queue = p.append(t.queue);
  return t;
};
Scheduler.prototype.schedule = function (steps) {
  let t = this.current;
  for (let i = 0; i < steps; i++) {
    let tries = 0;
    while (!t.ready() && tries < 4) {
      t = t.next;
      tries++;
    }
    if (tries === 4) break;
    t = t.run(this);
  }
  this.current = t;
};
function run(n) {
  const s = new Scheduler();
  let q = null;
  for (let i = 0; i < 6; i++) q = new Packet(q, 0, i % 3);
  const w = new Worker(0, null, q);
  const h1 = new Handler(1, null, null);
  const h2 = new Handler(2, null, null);
  const k = new Sink(3, w, null);
  w.next = h1;
  h1.next = h2;
  h2.next = k;
  s.add(w);
  s.add(h1);
  s.add(h2);
  s.add(k);
  s.current = w;
  s.schedule(n);
  return (s.sent + w.count * 3 + h1.total + h2.total + k.seen + KIND_SINK) | 0;
}
console.log(run(N));

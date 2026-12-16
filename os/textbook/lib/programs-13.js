// lib/programs-13.js — Chapter 13's systems for OS-7 Monolingual, in the book's process language (lib/os7.js).
const P = {};

// pipeline: gen computes n squares into its array and sends them; sum receives them into its array and prints the total.
P.pipeline = (n = 20) => `process gen {
  var i = 0;
  array sq[${n}];
  while (i < ${n}) {
    sq[i] = i * i;
    i = i + 1;
  }
  i = 0;
  while (i < ${n}) {
    send(sum, sq[i]);
    i = i + 1;
  }
}
process sum {
  var i = 0;
  var t = 0;
  array got[${n}];
  while (i < ${n}) {
    got[i] = recv();
    t = t + got[i];
    i = i + 1;
  }
  print(t);
  putc(10);
}`;

// vault and snoop: snoop's array is 4096 bytes above vault's, so index −1024 of snoop's array names vault's secret.
P.snoop = `process vault {
  array secret[4] = { 4242, 1, 2, 3 };
}
process snoop {
  array a[4];
  print(a[0 - 1024]);
  putc(10);
}`;

// logger, with state spill: the logger numbers each client's lines itself, in lines[c]. The clients send c·1000 + n.
P.spill = `process a {
  send(logger, 1000 + 11);
  send(logger, 1000 + 12);
}
process b {
  send(logger, 2000 + 21);
}
process logger {
  var m = 0;
  var c = 0;
  array lines[4];
  while (pending()) {
    m = recv();
    c = m / 1000;
    lines[c] = lines[c] + 1;
    print(c);
    putc(46);
    print(lines[c]);
    putc(32);
    print(m % 1000);
    putc(10);
  }
}`;

// the same system without state spill: each client keeps its own count and sends it with the line.
P.nospill = `process a {
  array n[1];
  n[0] = n[0] + 1;
  send(logger, 100000 + n[0] * 1000 + 11);
  n[0] = n[0] + 1;
  send(logger, 100000 + n[0] * 1000 + 12);
}
process b {
  array n[1];
  n[0] = n[0] + 1;
  send(logger, 200000 + n[0] * 1000 + 21);
}
process logger {
  var m = 0;
  while (pending()) {
    m = recv();
    print(m / 100000);
    putc(46);
    print(m / 1000 % 100);
    putc(32);
    print(m % 1000);
    putc(10);
  }
}`;
module.exports = P;

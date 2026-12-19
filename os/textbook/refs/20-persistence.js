// refs/20-persistence.js — the sources Chapter 20 links. Each was opened for the claims the chapter makes from it.
// It also links ids defined elsewhere: swingset, spritely, capnprpc (refs/19-ocap.js), wizer and granny25
// (refs/21-edge.js), mvvm24 (refs/16-distributed.js).
module.exports = {
  atkinson95: { kind: 'paper', title: 'Orthogonally Persistent Object Systems', authors: 'Malcolm Atkinson and Ronald Morrison', year: '1995',
    about: 'The survey that states the three principles of orthogonal persistence (persistence independence, data type orthogonality, identification by reachability) and describes persistent identifiers, swizzling and checkpoints.',
    links: [['https://doi.org/10.1007/BF01231642', 'VLDB Journal 4(3)'], ['https://archive.cs.st-andrews.ac.uk/papers/download/AM95.pdf', 'PDF']] },
  hardy85: { kind: 'paper', title: 'The KeyKOS Architecture', authors: 'Norman Hardy', year: '1985',
    about: 'A capability operating system with a single-level store: domains do not see the disk, and the kernel checkpoints all data and processes every few minutes and restarts from the last checkpoint.',
    links: [['http://www.cap-lore.com/CapTheory/upenn/OSRpaper.html', 'text (Operating Systems Review, 1985)']] },
  bomberger92: { kind: 'paper', title: 'The KeyKOS Nanokernel Architecture', authors: 'Alan C. Bomberger, A. Peri Frantz, William S. Frantz, Ann C. Hardy, Norman Hardy, Charles R. Landau and Jonathan S. Shapiro', year: '1992',
    about: 'KeyKOS’s kernel in production since 1983: system-wide checkpoints to two disk areas with processes frozen only for a sweep of memory, page journaling for commits, and restart in under 30 seconds.',
    links: [['https://css.csail.mit.edu/6.858/2013/readings/keykos.pdf', 'PDF (USENIX Workshop on Micro-kernels, 1992)']] },
  shapiro02: { kind: 'paper', title: 'Design Evolution of the EROS Single-Level Store', authors: 'Jonathan S. Shapiro and Jonathan Adams', year: '2002',
    about: 'Three generations of EROS’s single-level store: snapshots that mark dirty objects copy-on-write, an append-only checkpoint area, a commit by directory and log header, and a migrator to home locations.',
    links: [['https://www.usenix.org/legacy/publications/library/proceedings/usenix02/shapiro.html', 'USENIX ATC 2002']] },
  grasshopper94: { kind: 'paper', title: 'Grasshopper: An Orthogonally Persistent Operating System', authors: 'Alan Dearle, Rex di Bona, James Farrow, Frans Henskens, Anders Lindström, John Rosenberg and Francis Vaughan', year: '1994',
    about: 'An operating system built for orthogonal persistence from containers (storage), loci (execution) and capabilities; discusses why separately stabilised containers are inconsistent and how causally dependent parts must stabilise together.',
    links: [['https://archive.cs.st-andrews.ac.uk/gh/pub/gh-10.pdf', 'PDF (Computing Systems 7(3))']] },
  twizzler20: { kind: 'paper', title: 'Twizzler: a Data-Centric OS for Non-Volatile Memory', authors: 'Daniel Bittman, Peter Alvaro, Pankaj Mehra, Darrell D. E. Long and Ethan L. Miller', year: '2020',
    about: 'Persistent pointers as 64-bit (foreign-object-table index, offset) pairs, with 128-bit object identifiers kept in a table inside each object, so that objects stay valid across runs and machines without swizzling.',
    links: [['https://www.usenix.org/conference/atc20/presentation/bittman', 'USENIX ATC 2020']] },
  chandy85: { kind: 'paper', title: 'Distributed Snapshots: Determining Global States of Distributed Systems', authors: 'K. Mani Chandy and Leslie Lamport', year: '1985',
    about: 'The marker algorithm that records a consistent global state, process states and channel states, of processes communicating over FIFO channels, without stopping the computation.',
    links: [['https://doi.org/10.1145/214451.214456', 'ACM TOCS 3(1)'], ['https://lamport.azurewebsites.net/pubs/chandy.pdf', 'PDF']] },
};

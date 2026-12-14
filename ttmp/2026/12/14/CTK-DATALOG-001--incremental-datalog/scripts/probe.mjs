// Count indexed source probes for the transitive closure of a chain.
for (const edges of [3,4]) {
  let frontier=edges, known=0, naive=0, delta=0;
  while(frontier) {
    known+=frontier;
    naive+=known;
    delta+=frontier;
    frontier--;
  }
  console.log({edges,known,naive,delta});
}

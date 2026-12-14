// Reconcile reported counts, without assuming which items contributed.
for (const [host, isolated] of [['x64',665],['arm64',663]]) {
  console.log(host, {belowMinimum:493-458, missingRelativeToIsolated:isolated-458});
}
console.log('required ledger total', 78879+6547+1);

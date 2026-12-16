// Gate correctness suite. The timing request supplies a commit instead.
process.argv[2] = '--probe';
await import('./06-startup.mjs');

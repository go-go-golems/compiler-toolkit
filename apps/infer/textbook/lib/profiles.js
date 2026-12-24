// lib/profiles.js: what a machine can do, as in §5.8: launch in µs, peak in GFLOP/s, bandwidth in GB/s.
module.exports = { core: { name: 'the book’s processor core', launch: 0.05, peak: 30, bandwidth: 26 }, h100: { name: 'NVIDIA H100', launch: 3, peak: 67000, bandwidth: 3350 } };

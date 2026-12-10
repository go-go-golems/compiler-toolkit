// navier-stokes: the density field after N frames, summed as Octane's own check does (truncated tenths)
function __checksum() { var d = solver.getDens(), s = 0; for (var i = 0; i < d.length; i++) s += ~~(d[i] * 10); return s; }

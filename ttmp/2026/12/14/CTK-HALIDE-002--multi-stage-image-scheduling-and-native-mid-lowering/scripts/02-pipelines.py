"""Independent Halide CPU programs and equivalent named tap definitions."""
import json
from importlib.metadata import version

import halide as h
import numpy as np


def stage(name, *terms):
    taps = [dict(zip(("from", "dx", "dy", "factor"), t)) for t in terms]
    return {"name": name, "taps": taps}


def render(name, width, height, kind):
    x, y = h.Var("x"), h.Var("y")
    # Independent, explicit halo arithmetic. Keep row/column order visible.
    w, rows = (width+2, height+2) if kind == "directional" else (width+3, height+4)
    ramp = np.arange(rows*w, dtype=np.uint32).reshape(rows, w)
    pixels = ((ramp*ramp + 3*ramp) % 256).astype(np.uint8)
    if name == "impulse":
        pixels.fill(0)
        pixels[-1,-1] = 255
    source = h.Buffer(pixels)
    p, b, d, f = (h.Func() for _ in range(4))
    if kind == "directional":
        # Logical input [-1,W+1) x [-1,H+1) has physical origin (0,0).
        p[x,y] = (h.cast(h.Int(32),source[x,y+1])
                  + 2*h.cast(h.Int(32),source[x+1,y+1])
                  + h.cast(h.Int(32),source[x+2,y+1]))
        b[x,y] = p[x,y-1] + 2*p[x,y] + p[x,y+1]
        d[x,y] = p[x,y+1] - p[x,y-1]
        f[x,y] = b[x,y] + 4*d[x,y]
        stages = [
            stage("P", ("input",-1,0,1), ("input",0,0,2), ("input",1,0,1)),
            stage("B", ("P",0,-1,1), ("P",0,0,2), ("P",0,1,1)),
            stage("D", ("P",0,1,1), ("P",0,-1,-1)),
            stage("F", ("B",0,0,1), ("D",0,0,4)),
        ]
    else:
        # P required over [-1,W+1) x [-2,H+2). Input extends one more column.
        p[x,y] = 300*h.cast(h.Int(32),source[x+1,y+2]) - h.cast(h.Int(32),source[x+2,y+2])
        b[x,y] = p[x-1,y-2] - p[x,y]
        d[x,y] = 2*p[x+1,y+2] + p[x,y]
        f[x,y] = b[x,y] + d[x,y] + p[x,y]
        stages = [
            stage("F", ("B",0,0,1), ("D",0,0,1), ("P",0,0,1)),
            stage("D", ("P",1,2,2), ("P",0,0,1)),
            stage("B", ("P",-1,-2,1), ("P",0,0,-1)),
            stage("P", ("input",0,0,300), ("input",1,0,-1)),
        ]
    p.compute_root()
    output = np.asarray(f.realize([width, height]))
    return dict(name=name, width=width, height=height,
                pipeline=dict(stages=stages, output="F"),
                input=pixels.flatten().tolist(), output=output.flatten().tolist())


# Twice the window plus a tail exercises repeated overwrite and a short strip.
print(json.dumps(dict(halide=version("halide"), images=[
    render("directional", 5, 7, "directional"),
    render("impulse", 1, 1, "directional"),
    render("asymmetric", 4, 11, "asymmetric")
])))

"""Generate the valid-region box sum with Halide 21, independently of CTK."""
import json
from importlib.metadata import version
import halide as hl
import numpy as np

def oracle(pixels):
    a = hl.Buffer(pixels)
    x, y = hl.Var("x"), hl.Var("y")
    p, f = hl.Func("p"), hl.Func("f")
    p[x,y] = sum(hl.cast(hl.UInt(16), a[x+i,y]) for i in range(3))
    f[x,y] = sum(p[x,y+i] for i in range(3))
    p.compute_root()
    h,w = pixels.shape
    out = np.asarray(f.realize([w-2, h-2]))
    return {"width":w-2, "height":h-2, "input":pixels.flatten().tolist(),
            "output":out.flatten().tolist()}

corner = np.zeros((4,6),dtype=np.uint8)
corner[-1,-1] = 255
images = [np.arange(1,26,dtype=np.uint8).reshape(5,5),
          np.full((3,3),255,dtype=np.uint8), corner,
          np.arange(35,dtype=np.uint8).reshape(7,5)]
print(json.dumps({"halide":version("halide"), "images":[oracle(a) for a in images]}, indent=2))

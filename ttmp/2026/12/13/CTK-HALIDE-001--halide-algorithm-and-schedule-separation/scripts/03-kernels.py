"""Independent signed reference for the valid region of each separable kernel."""
import json
from importlib.metadata import version

import halide as hl
import numpy as np

def render(name, horizontal, vertical):
    # Odd height exercises at least two full window rotations and a partial strip.
    height, width = 2 * len(vertical) + 1, 2 * len(horizontal) + 1
    # A repeating byte ramp has both positive and negative jumps.
    pixels = np.arange((height+len(vertical)-1)*(width+len(horizontal)-1),dtype=np.uint32)
    pixels = ((pixels*73) % 256).astype(np.uint8).reshape(height+len(vertical)-1,-1)
    src = hl.Buffer(pixels)
    x,y = hl.Var('x'),hl.Var('y')
    p,f = hl.Func('horizontal'),hl.Func('result')
    p[x,y] = sum(c * hl.cast(hl.Int(32),src[x+i,y]) for i,c in enumerate(horizontal))
    f[x,y] = sum(c * p[x,y+i] for i,c in enumerate(vertical))
    p.compute_root()
    out = np.asarray(f.realize([width,height]))
    return dict(name=name, width=width,height=height,horizontal=horizontal,vertical=vertical,
                input=pixels.flatten().tolist(),output=out.flatten().tolist())

print(json.dumps(dict(halide=version("halide"), images=[
    render('identity',[1],[1]),
    render('sobel-x',[-1,0,1],[1,2,1]),
    render('sobel-y',[1,2,1],[-1,0,1]),
    render('binomial',[1,4,6,4,1],[1,4,6,4,1]),
    render('asymmetric',[2,-3],[1,0,-1,2]),
    render('wide',[256,256],[1,2]),
])))

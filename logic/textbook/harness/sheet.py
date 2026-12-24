# sheet.py N: all pictures of review/packN on one contact sheet, /tmp/sheet-N.png
import os; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import sys,glob
from PIL import Image
n=sys.argv[1]; fs=sorted(glob.glob(os.path.join(ROOT,'review',f'pack{n}','*.png')),key=lambda f:(f.split('/')[-1].split('-')[0],float(f.split('.')[-2].split('.')[-1]))); im=[Image.open(f).convert('RGB') for f in fs]
k=3; y=[0]*k; pos=[]
for m in im: c=y.index(min(y)); pos.append((c*745,y[c])); y[c]+=m.size[1]+12
W=Image.new('RGB',(745*k,max(y)),'white'); [W.paste(m,p) for m,p in zip(im,pos)]
W=W.resize((1500,int(W.size[1]*1500/W.size[0]))); W.save(f'/tmp/sheet-{n}.png'); print(W.size)

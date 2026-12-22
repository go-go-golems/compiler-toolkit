import glob,sys
from PIL import Image
fs=sys.argv[2:]; ims=[Image.open(f).convert('RGB').resize((640*1, int(Image.open(f).height*640/Image.open(f).width))) for f in fs]
cols=2; rows=[ims[i:i+cols] for i in range(0,len(ims),cols)]; H=sum(max(i.height for i in r)+10 for r in rows)
o=Image.new('RGB',(650*cols,H),'#bbb'); y=0
for r in rows:
    for k,i in enumerate(r): o.paste(i,(650*k,y))
    y+=max(i.height for i in r)+10
o.save(sys.argv[1])

import sys
from PIL import Image, ImageChops
a=Image.open(f'/srv/shots/old-{sys.argv[1]}.png').convert('RGB'); b=Image.open(f'/srv/shots/new-{sys.argv[1]}.png').convert('RGB')
print('sizes', a.size, b.size)
h=min(a.size[1],b.size[1]); d=ImageChops.difference(a.crop((0,0,1440,h)),b.crop((0,0,1440,h))).convert('L').point(lambda x:255 if x>40 else 0)
bbox=d.getbbox(); px=sum(d.histogram()[255:]) if bbox else 0
print('diff pixels', px, 'bbox', bbox)
# rows with diffs grouped
rows=[y for y in range(0,h,10) if d.crop((0,y,1440,min(y+10,h))).getbbox()]
groups=[];
for y in rows:
    if groups and y-groups[-1][1]<=30: groups[-1][1]=y
    else: groups.append([y,y])
print('diff bands', groups[:20])

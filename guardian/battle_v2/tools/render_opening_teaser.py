"""Offline opening render: repository backgrounds & sprites plus the project's original score.
Requires Python/Pillow and ffmpeg. Pass the original local orchestra WAV, not the OpenMusic mix.
"""
import sys, json, math, random, subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps, ImageEnhance
R=Path(__file__).resolve().parent.parent
A=R/'assets'; O=R/'media'; O.mkdir(exist_ok=True)
w,h,fps,dur=800,450,24,10
quality=Image.Resampling.LANCZOS
def ease(t):
 t=max(0,min(1,t));return t*t*(3-2*t)
def lerp(a,b,p):return a+(b-a)*p
def film_crop(im,cx,cy,zoom):
 iw,ih=im.size;base=max(w/iw,h/ih);sc=base*zoom
 return im.transform((w,h),Image.Transform.AFFINE,(1/sc,0,cx-w/(2*sc),0,1/sc,cy-h/(2*sc)),Image.Resampling.BICUBIC)
bg=Image.open(A/'bg_gate.webp').convert('RGB')
face=Image.open(A/'portrait_kael.webp').convert('RGB')
meta=json.load(open(A/'anim/meta.json'))['anims']
def strip(key):
 im=Image.open(A/'anim'/f'kael_{key}.webp').convert('RGBA')
 dim=meta[key];n=int(dim['frames']);fw=int(dim['frameW'])
 return [im.crop((i*fw,0,(i+1)*fw,im.height)) for i in range(n)]
walk=strip('walk'); idle=strip('idle')
font_dir='/usr/share/fonts/opentype/noto/'
title=ImageFont.truetype(font_dir+'NotoSerifCJK-Bold.ttc',42,index=1)
caption=ImageFont.truetype(font_dir+'NotoSansCJK-Regular.ttc',16,index=1)
font_en=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',11)
random.seed(44);dust=[(random.random()*w,random.random()*h,random.uniform(-7,7),random.uniform(5,21),random.uniform(0,6.28)) for i in range(28)]
mask=Image.new('L',(w,h));mp=mask.load()
for y in range(h):
 for x in range(w):
  u=(x-w*.5)/(w*.68); v=(y-h*.44)/(h*.71)
  mp[x,y]=int(max(0,min(150,103*(u*u+v*v))))
filter_audio='highpass=f=38,volume=0.7dB,afade=t=in:st=0:d=0.7,afade=t=out:st=8.2:d=1.8'
cmd=['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r',str(fps),'-i','-','-ss','11.65','-i',str(Path(sys.argv[1]).resolve()),'-t',str(dur),'-af',filter_audio,'-c:v','libx264','-crf','26','-maxrate','360k','-bufsize','480k','-preset','medium','-pix_fmt','yuv420p','-c:a','aac','-b:a','64k','-movflags','+faststart',str(O/'opening.mp4')]
proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
for f in range(fps*dur):
 t=f/fps; p=ease(t/6.4)
 shot=film_crop(bg,lerp(836,918,p),lerp(470.5,476,p),lerp(1,1.14,p)).convert('RGBA')
 shade=Image.new('RGBA',(w,h),(5,10,19,0));shade.putalpha(mask)
 shot.alpha_composite(shade)
 advance=ease((t-.62)/5.4);cx=lerp(98,376,advance);cy=lerp(406,387,advance)
 sz=lerp(.36,.41,advance)
 lay=Image.new('RGBA',(w,h));d=ImageDraw.Draw(lay)
 d.ellipse((cx-34,cy-5,cx+35,cy+9),fill=(0,0,0,125))
 shot.alpha_composite(lay.filter(ImageFilter.GaussianBlur(9)))
 step=(max(0,t-.55)*9)
 moving=.62<t<5.87;frames=walk if moving else idle;mark=meta['walk' if moving else 'idle']
 sprite=frames[int(step if frames is walk else t*2.8)%len(frames)]
 sprite=ImageEnhance.Brightness(sprite).enhance(.87)
 sprite=sprite.resize((int(sprite.width*sz),int(sprite.height*sz)),quality)
 shot.alpha_composite(sprite,(int(cx-sprite.width*mark['anchorX']),int(cy-sprite.height*mark['anchorY'])))
 effects=Image.new('RGBA',(w,h));draw=ImageDraw.Draw(effects)
 for x,y,vx,vy,phase in dust:
  x=(x+vx*t)%w; y=(y-vy*t)%h; a=int(33*(.5+.5*math.sin(phase+t*1.7)))
  draw.ellipse((x,y,x+1.4,y+1.4),fill=(219,194,158,a))
 shot.alpha_composite(effects)
 blend=ease((t-6.2)/1.12)
 if blend:
  t2=ease((t-6.2)/3.8)
  detail=film_crop(face,lerp(111,109,t2),lerp(110,107,t2),lerp(1.04,1.15,t2))
  detail=ImageEnhance.Brightness(detail).enhance(.73)
  lt=Image.new('RGBA',(w,h),(6,11,19,255));lt.alpha_composite(detail.convert('RGBA'),(105,0))
  lmask=Image.new('L',(w,1));lmask.putdata([int(235*(1-ease((i-125)/385))) for i in range(w)])
  grad=Image.new('RGBA',(w,h),(7,11,18,255));grad.putalpha(lmask.resize((w,h)))
  lt.alpha_composite(grad)
  shot=Image.blend(shot,lt,blend)
 if t>7.24:
  alpha=int(255*ease((t-7.24)/.72))
  lay=Image.new('RGBA',(w,h));d=ImageDraw.Draw(lay)
  d.line((64,176,130,176),fill=(204,170,117,alpha),width=2)
  d.text((64,141),'THE LAST GATEKEEPER',font=font_en,fill=(229,204,161,alpha))
  d.text((61,185),'마지막 성문의',font=title,fill=(249,238,220,alpha),stroke_width=1,stroke_fill=(10,14,19,alpha))
  d.text((61,240),'수호자',font=title,fill=(249,238,220,alpha),stroke_width=1,stroke_fill=(10,14,19,alpha))
  shot.alpha_composite(lay)
 fade=1-ease(t/.6)
 if fade>0:shot=Image.blend(shot,Image.new('RGBA',shot.size,(5,8,14,255)),fade)
 if f==74:shot.convert('RGB').save(O/'opening-poster.webp','WEBP',quality=72)
 if f in (72,140,214):shot.convert('RGB').save(f'/tmp/opening-qc-{f}.jpg',quality=78)
 proc.stdin.write(shot.convert('RGB').tobytes())
proc.stdin.close()
if proc.wait(): raise SystemExit('Encoding failed')

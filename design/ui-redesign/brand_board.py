"""Draws 00-brand/landscape.png and portrait.png (colours, video themes, type). Run from the repo root."""
from PIL import Image, ImageDraw, ImageFont
D='design/ui-redesign/00-brand'
F='C:/Windows/Fonts/segoeui.ttf'; FB='C:/Windows/Fonts/segoeuib.ttf'
def font(s,b=False): return ImageFont.truetype(FB if b else F,s)
app=[('bg','#05060c','page background'),('text','#e8ecff','main text'),('muted','#8a93b8','secondary text'),('accent','#59d8ff','cyan: Studio, lit keys'),('accent-2','#a77bff','violet: gradients'),('gold','#e3a04a','logo gold: Play buttons'),('danger','#ff5c7a','errors, wrong notes')]
themes={'Aurora (default video theme)':['#070a1c','#00f0ff','#2f8bff','#8a5cff','#ff4fd8','#3cffb4'],'Royal Gold':['#140904','#ff9a1f','#ffc94d','#ffe9a3','#d9772b','#b54a1f'],'Tiranga':['#06081f','#ff8a1c','#ffb057','#fff7ee','#5fd65a','#139a22'],'Neon Synthwave':['#160421','#00f6ff','#ff2bd6','#ff7a00','#7d5bff','#2540ff']}
for name,W,H,cols in [('landscape',1480,924,7),('portrait',780,1688,2)]:
  im=Image.new('RGB',(W,H),'#05060c'); d=ImageDraw.Draw(im); pad=40
  d.text((pad,30),'KeySutra: brand today',font=font(40,True),fill='#e8ecff')
  logo=Image.open(f'{D}/logo-mark.png').convert('RGBA'); logo.thumbnail((120,120)); im.paste(logo,(W-pad-logo.width,24),logo)
  y=110; d.text((pad,y),'App colours (globals.css)',font=font(22,True),fill='#8a93b8'); y+=40
  cw=(W-2*pad)//cols
  for i,(n,c,u) in enumerate(app):
    x=pad+(i%cols)*cw; yy=y+(i//cols)*150
    d.rounded_rectangle((x,yy,x+cw-14,yy+70),12,fill=c,outline='#2a3050')
    d.text((x,yy+78),f'{n}  {c}',font=font(17,True),fill='#e8ecff'); d.text((x,yy+102),u,font=font(14),fill='#8a93b8')
  y+=150*((len(app)+cols-1)//cols)+10
  d.text((pad,y),'Video themes (themes.ts)',font=font(22,True),fill='#8a93b8'); y+=40
  tcols=2 if W>1000 else 1; tw=(W-2*pad)//tcols
  for i,(t,cs) in enumerate(themes.items()):
    x=pad+(i%tcols)*tw; yy=y+(i//tcols)*95
    d.text((x,yy),t,font=font(17,True),fill='#e8ecff')
    sw=(tw-20)//len(cs)
    for k,c in enumerate(cs): d.rectangle((x+k*sw,yy+28,x+(k+1)*sw-4,yy+75),fill=c)
  y+=95*((len(themes)+tcols-1)//tcols)+15
  d.text((pad,y),'Type: Outfit (UI), Cinzel (titles)',font=font(22,True),fill='#8a93b8'); y+=40
  d.text((pad,y),'Outfit: Practise, 50%, Start section 1',font=font(26),fill='#e8ecff'); y+=40
  d.text((pad,y),'CINZEL: COMPOSER, JAN GAN MAN',font=ImageFont.truetype('C:/Windows/Fonts/times.ttf',28),fill='#e3a04a'); y+=50
  d.text((pad,y),'(shown here in stand-in fonts; the app bundles the real ones)',font=font(14),fill='#8a93b8')
  im.save(f'{D}/{name}.png')

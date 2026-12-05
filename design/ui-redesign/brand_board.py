"""Draws 00-brand/landscape.png and portrait.png (colours, video themes, type). Run from the repo root."""
from PIL import Image, ImageDraw, ImageFont
D='design/ui-redesign/00-brand'
F='C:/Windows/Fonts/segoeui.ttf'; FB='C:/Windows/Fonts/segoeuib.ttf'
def font(s,b=False): return ImageFont.truetype(FB if b else F,s)
app=[('obsidian','#050507','canvas, stage'),('ivory','#f6e7cf','text, white keys'),('gold','#cd9753','actions, selection'),('amber','#eb892d','finger badges, CTA end'),('blue','#1c8fbe','live: lit keys, MIDI, mic'),('purple','#7044b4','AI coach, Composer'),('danger','#e25563','errors, wrong notes')]
themes={'Aurora':['#070a1c','#00f0ff','#2f8bff','#8a5cff','#ff4fd8','#3cffb4'],'Royal Gold (default video theme)':['#140904','#ff9a1f','#ffc94d','#ffe9a3','#d9772b','#b54a1f'],'Tiranga':['#06081f','#ff8a1c','#ffb057','#fff7ee','#5fd65a','#139a22'],'Neon Synthwave':['#160421','#00f6ff','#ff2bd6','#ff7a00','#7d5bff','#2540ff']}
for name,W,H,cols in [('landscape',1480,924,7),('portrait',780,1688,2)]:
  im=Image.new('RGB',(W,H),'#050507'); d=ImageDraw.Draw(im); pad=40
  d.text((pad,30),'KeySutra: design system v2',font=font(40,True),fill='#f6e7cf')
  logo=Image.open(f'{D}/logo-mark.png').convert('RGBA'); logo.thumbnail((120,120)); im.paste(logo,(W-pad-logo.width,24),logo)
  y=110; d.text((pad,y),'Colours (tokens.css)',font=font(22,True),fill='#b9ac9b'); y+=40
  cw=(W-2*pad)//cols
  for i,(n,c,u) in enumerate(app):
    x=pad+(i%cols)*cw; yy=y+(i//cols)*150
    d.rounded_rectangle((x,yy,x+cw-14,yy+70),12,fill=c,outline='#27232c')
    d.text((x,yy+78),f'{n}  {c}',font=font(17,True),fill='#f6e7cf'); d.text((x,yy+102),u,font=font(14),fill='#b9ac9b')
  y+=150*((len(app)+cols-1)//cols)+10
  d.text((pad,y),'Video themes (themes.ts)',font=font(22,True),fill='#b9ac9b'); y+=40
  tcols=2 if W>1000 else 1; tw=(W-2*pad)//tcols
  for i,(t,cs) in enumerate(themes.items()):
    x=pad+(i%tcols)*tw; yy=y+(i//tcols)*95
    d.text((x,yy),t,font=font(17,True),fill='#f6e7cf')
    sw=(tw-20)//len(cs)
    for k,c in enumerate(cs): d.rectangle((x+k*sw,yy+28,x+(k+1)*sw-4,yy+75),fill=c)
  y+=95*((len(themes)+tcols-1)//tcols)+15
  d.text((pad,y),'Type: Outfit (UI), Cinzel (titles), JetBrains Mono (musical data)',font=font(22,True),fill='#b9ac9b'); y+=40
  d.text((pad,y),'Outfit: Practise, 50%, Start section 1',font=font(26),fill='#f6e7cf'); y+=40
  d.text((pad,y),'CINZEL: COMPOSER, JAN GAN MAN',font=ImageFont.truetype('C:/Windows/Fonts/times.ttf',28),fill='#cd9753'); y+=50
  d.text((pad,y),'(shown here in stand-in fonts; the app bundles the real ones)',font=font(14),fill='#b9ac9b')
  im.save(f'{D}/{name}.png')

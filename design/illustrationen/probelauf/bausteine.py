# Reference for step 1.8: building blocks and the ten approved dishes made from them.
# Run with: python3 bausteine.py (writes the SVG files next to it)
import math,random
import os
out=os.path.join(os.path.dirname(os.path.abspath(__file__)),'')
R=random.Random(7)
def c(x,y,r,f,e=''): return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{f}" {e}/>'
def el(x,y,a,b,f,rot=0,e=''): return f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{a}" ry="{b}" fill="{f}" transform="rotate({rot:.0f} {x:.1f} {y:.1f})" {e}/>'
def rr(x,y,w,h,r,f,rot=0,e=''): return f'<rect x="{x-w/2:.1f}" y="{y-h/2:.1f}" width="{w}" height="{h}" rx="{r}" fill="{f}" transform="rotate({rot:.0f} {x:.1f} {y:.1f})" {e}/>'
def leaf(x,y,s,rot,f='#5E7A33',v='#8FA65A'):
    return f'<g transform="translate({x:.1f} {y:.1f}) rotate({rot:.0f}) scale({s})"><path d="M0 -18C13 -10 13 9 0 18C-13 9 -13 -10 0 -18Z" fill="{f}"/><path d="M0 -18C13 -10 13 9 0 18Z" fill="#000" opacity=".12"/><path d="M0 -13V22M0 -4l6 -5M0 -4l-6 -5M0 5l6 -5M0 5l-6 -5" stroke="{v}" stroke-width="1.6" fill="none" stroke-linecap="round"/></g>'
def pts(n,rad,mind,cx=200,cy=150):
    p=[];t=0
    while len(p)<n and t<9000:
        t+=1;a=R.random()*6.283;q=rad*math.sqrt(R.random());x=cx+q*math.cos(a);y=cy+q*math.sin(a)
        if all((x-u)**2+(y-w)**2>mind**2 for u,w in p): p.append((x,y))
    return p
def bowl(food,inner,rim='#FBF3E2',edge='#E2CFA9',r=128):
    return c(209,163,r+2,'#2B2018','opacity=".22"')+c(200,150,r,edge)+c(198,147,r-3,rim)+c(200,150,r-15,edge)+c(200,151,r-19,food)+f'<path d="M{200-(r-19)} 151A{r-19} {r-19} 0 0 1 {200+(r-19)} 151A{r-19} {r-23} 0 0 0 {200-(r-19)} 151Z" fill="#2B2018" opacity=".16"/>'+inner
def cloth(col,line):
    s=''.join(f'<path d="M{x} 0V300" stroke="{line}" stroke-width="7" opacity=".55"/>' for x in range(18,400,52))
    return f'<rect width="400" height="300" fill="{col}"/>'+s+''.join(f'<path d="M0 {y}H400" stroke="{line}" stroke-width="7" opacity=".55"/>' for y in range(20,300,52))
def wood(a,b):
    s=f'<rect width="400" height="300" fill="{a}"/>'
    for i,y in enumerate(range(0,300,60)):
        s+=f'<path d="M0 {y}H400" stroke="{b}" stroke-width="3"/><path d="M{20+i*37} {y+22}q60 -9 130 0t120 4M{120-i*20} {y+42}q70 8 150 0" stroke="{b}" stroke-width="1.6" fill="none" opacity=".7"/>'
    return s
def spoon(x,y,rot,col='#C9A06A',d='#A97F4B'):
    return f'<g transform="translate({x} {y}) rotate({rot})"><g opacity=".2" transform="translate(5 7)"><ellipse rx="17" ry="25" fill="#2B2018"/><rect x="-5" y="20" width="10" height="120" rx="5" fill="#2B2018"/></g><rect x="-5" y="18" width="10" height="124" rx="5" fill="{col}"/><ellipse rx="17" ry="25" fill="{col}"/><ellipse cy="1" rx="11.500" ry="18" fill="{d}"/></g>'
def save(n,body,vb='0 0 400 300'): open(out+n+'.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{body}</svg>')
def pan(food,inner,col='#3A3F3E',rim='#565D5B',r=122,handle=True):
    h=('<g opacity=".2" transform="translate(7 9)"><rect x="300" y="132" width="130" height="30" rx="12" fill="#2B2018"/></g><rect x="300" y="132" width="130" height="30" rx="12" fill="#5A3420"/><rect x="300" y="132" width="26" height="30" rx="5" fill="'+rim+'"/>') if handle else ''.join(f'<rect x="{x}" y="118" width="36" height="58" rx="16" fill="{rim}"/>' for x in(62,302))
    return h+c(209,163,r+2,'#2B2018','opacity=".22"')+c(200,150,r,rim)+c(200,150,r-9,col)+c(200,151,r-17,food)+inner
def wedge(a0,a1,f,r=108):
    p=lambda a:(200+r*math.cos(math.radians(a)),151+r*math.sin(math.radians(a)))
    x0,y0=p(a0);x1,y1=p(a1);return f'<path d="M200 151L{x0:.1f} {y0:.1f}A{r} {r} 0 0 1 {x1:.1f} {y1:.1f}Z" fill="{f}"/>'
def pol(a,q): return 200+q*math.cos(math.radians(a)),151+q*math.sin(math.radians(a))
R.seed(5);D='#2B2018'
sh=lambda x,y,a,b,rot=0:el(x+4,y+6,a,b,D,rot,'opacity=".22"')
U=R.uniform
def plate(inner,r=134): return bowl('#FFF8EA',inner,'#FFF8EA','#DCCBAA',r)
def herbs(n,rad,cx=200,cy=150,m=8): return ''.join(rr(x,y,8,3.4,1.7,R.choice(['#5E7A33','#7D9A45','#4F6B28']),R.random()*180) for x,y in pts(n,rad,m,cx,cy))
def P(d,f='none',st=None,w=0,e=''): return f'<path d="{d}" fill="{f}"'+(f' stroke="{st}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"' if st else '')+f' {e}/>'
def fork(x,y,rot): return f'<g transform="translate({x} {y}) rotate({rot})"><g fill="#E8E0CF"><rect x="-4" y="20" width="8" height="150" rx="4"/><path d="M-14 -30v34q0 20 14 20t14 -20v-34h-5v30h-6v-30h-6v30h-6v-30Z"/></g></g>'
# 1 Lasagne: Auflaufform
s=rr(207,162,308,218,26,D,0,'opacity=".22"')+rr(200,150,340,56,20,'#A8481C')+rr(200,150,308,218,26,'#C96A40')+rr(200,150,284,194,16,'#8A3E0C')+rr(200,150,276,186,14,'#E9B650')
for x,y in pts(26,160,34):
    if 80<x<320 and 72<y<228: s+=el(x,y,U(14,24),U(10,16),R.choice(['#F6D98A','#F9E4A8','#D98A2E','#C5661F']),R.random()*180,'opacity=".85"')
for x,y in pts(30,165,26):
    if 78<x<322 and 70<y<230: s+=c(x,y,U(3,6),R.choice(['#A9501A','#B9532A','#8A3E0C']),'opacity=".75"')
s+=P('M200 58V242M64 120H336M64 182H336','none','#A9601F',4,'opacity=".8"')+leaf(192,146,1.2,-40)+leaf(214,152,1.1,50)+leaf(204,166,.8,170)
save('01-lasagne',cloth('#97A567','#A9B67C')+s)
# 2 Linseneintopf
s=P('M112 135C140 80 250 75 288 130','none','#A9743A',10,'opacity=".7"')
for x,y in pts(150,102,11): s+=el(x+1,y+2,6.5,5,'#3E220C',0,'opacity=".4"')+el(x,y,6.5,5,R.choice(['#8A5A2B','#A06C35','#6F4520','#B58247']),R.random()*180)+el(x-1.5,y-1.5,2.4,1.4,'#D9AE74')
for i,(x,y) in enumerate(pts(20,86,29)):
    a=R.random()*180
    if i%4==0: s+=el(x+2,y+4,17,13,D,a,'opacity=".25"')+el(x,y,17,13,'#A8481C',a)+el(x,y,14,10,'#D9805A',a)+c(x-3,y-2,1.8,'#F6D5BC')+c(x+4,y+3,1.6,'#F6D5BC')
    elif i%4==1: s+=c(x+2,y+3,11,D,'opacity=".25"')+c(x,y,11,'#E77F2B')+c(x,y,5.5,'#F7AE62')
    else: s+=rr(x+2,y+3,21,20,4,D,a,'opacity=".25"')+rr(x,y,21,20,4,'#E3C06A',a)+rr(x-1,y-1,15,14,3,'#F3DC98',a)
s+=herbs(45,98)
save('02-linseneintopf',wood('#8B5A33','#74482A')+spoon(368,66,14)+bowl('#7A4A20',s,'#5F7A78','#47605E'))
# 3 Schnitzel, Zitrone, Bratkartoffeln, Petersilie
o='M110 128C118 84 176 66 214 84C254 76 288 112 270 146C262 178 214 186 184 176C142 186 98 168 110 128Z'
s=f'<g transform="translate(5 8)">{P(o,D,e="opacity=\'.22\'")}</g>'+P(o,'#B9701F')+f'<g transform="translate(190 128) scale(.93) translate(-191 -130)">{P(o,"#DD9A3A")}</g>'
for x,y in pts(60,62,9,190,128): s+=el(x,y,U(3,7),U(2,4),R.choice(['#C27A26','#EDB65C','#F5CB7E']),R.random()*180,'opacity=".8"')
s+=sh(196,122,25,25)+c(196,122,25,'#EDBE2C')+c(196,122,21.5,'#FFF6CF')+c(196,122,18.5,'#F6D65C')+''.join(P(f'M196 122L{196+18*math.cos(t*.785):.1f} {122+18*math.sin(t*.785):.1f}','none','#FFF6CF',2.4) for t in range(8))
for x,y in pts(11,34,20,158,216)+pts(9,30,20,226,218): s+=el(x+2,y+4,14,11,D,0,'opacity=".22"')+el(x,y,14,11,'#C98A2B',U(0,180))+el(x-1,y-1,11,8,'#F0CB6B',U(0,180))
s+=herbs(16,34,190,216)+leaf(262,196,.9,40)+leaf(272,178,.8,80)
save('03-schnitzel',cloth('#B9532A','#C96A40')+fork(36,90,-6)+plate(s))
# 4 Käsekuchen: ganz mit herausgezogenem Stück
def pie(cx,cy,r,a0,a1,f):
    p=lambda a:(cx+r*math.cos(math.radians(a)),cy+r*math.sin(math.radians(a)));x0,y0=p(a0);x1,y1=p(a1)
    return P(f'M{cx} {cy}L{x0:.1f} {y0:.1f}A{r} {r} 0 {int(a1-a0>180)} 1 {x1:.1f} {y1:.1f}Z',f)
s=''
for cx,cy,a0,a1 in((196,150,50,360),(222,162,2,48)):
    s+=f'<g opacity=".22" transform="translate(4 7)">{pie(cx,cy,104,a0,a1,D)}</g>'+pie(cx,cy,104,a0,a1,'#B9701F')+pie(cx,cy,95,a0,a1,'#F0BE5A')+pie(cx,cy,84,a0,a1,'#F9DE96')+pie(cx,cy,60,a0,a1,'#FCEBB9')
for a in range(56,360,10): s+=c(196+100*math.cos(math.radians(a)),150+100*math.sin(math.radians(a)),3,'#D9943A')
for x,y in pts(12,50,24,170,130): s+=el(x,y,U(6,13),U(3,6),'#E3A03F',U(0,180),'opacity=".55"')
s+=''.join(P(f'M196 150L{196+103*math.cos(math.radians(a)):.1f} {150+103*math.sin(math.radians(a)):.1f}','none','#D9943A',2,'opacity=".7"') for a in range(95,360,45))
save('04-kaesekuchen',wood('#6A7341','#59622F')+plate(s,140))
# 5 Griechischer Salat
s=''
for x,y in pts(12,84,36): s+=leaf(x,y,1.5,U(0,360),'#7D9A45','#C5D592')
for i,(x,y) in enumerate(pts(34,88,24)):
    a=U(0,360);k=i%5
    if k<2: s+=el(x+2,y+4,17,16,D,a,'opacity=".22"')+el(x,y,17,16,'#4C7434',a)+el(x,y,14.5,13.5,'#D3E3A6',a)+el(x,y,7,6.5,'#E8F0C8',a)
    elif k==2: s+=f'<g transform="translate({x:.1f} {y:.1f}) rotate({a:.0f})">'+P('M-19 -6A20 20 0 0 0 19 -6Z','#B9301A')+P('M-14 -4A15 15 0 0 0 14 -4Z','#E4573A')+el(-5,1,2.5,1.6,'#F8D98C')+el(5,1,2.5,1.6,'#F8D98C')+'</g>'
    elif k==3: s+=rr(x+3,y+4,25,23,3,D,a,'opacity=".22"')+rr(x,y,25,23,3,'#E9E0CB',a)+rr(x-1,y-1,21,18,2,'#FFFDF6',a)
    else: s+=c(x+2,y+3,9.5,D,'opacity=".25"')+c(x,y,9.5,'#4A2B45')+c(x,y,3.6,'#23121F')+c(x-4,y-4,2,'#9A7694')
for x,y in pts(8,82,42): s+=f'<g transform="rotate({U(0,360):.0f} {x:.1f} {y:.1f})">'+P(f'M{x-15:.1f} {y:.1f}a15 13 0 0 1 30 0','none','#A8527F',4)+P(f'M{x-11:.1f} {y:.1f}a11 9 0 0 1 22 0','none','#F3DCE8',3)+'</g>'
s+=herbs(24,92)
save('05-griechischer-salat',wood('#DDA43A','#C88F2A')+spoon(366,64,16,'#8B5A33','#74482A')+bowl('#A9BB62',s,'#FBF3E2'))
# 6 Shakshuka
s=P('M118 130C140 80 250 78 284 132','none','#E8623A',12,'opacity=".6"')
for x,y in pts(34,94,21): s+=rr(x,y,U(14,30),7,3.5,R.choice(['#E4573A','#F08A24','#D9A82E','#8E2310']),U(0,180))
for x,y in((158,112),(236,118),(164,188),(236,192)):
    q=' '.join(f'{x+(33+U(-5,5))*math.cos(t*.785):.1f},{y+(29+U(-5,5))*math.sin(t*.785):.1f}' for t in range(8));s+=f'<polygon points="{q}" fill="#FFFDF6" stroke="#FFFDF6" stroke-width="12" stroke-linejoin="round"/>'+c(x+1,y+2,14.5,'#C9741A')+c(x,y,14,'#F2A62A')+c(x-4,y-4,4.5,'#FBD37A')
for x,y in pts(12,90,30): s+=rr(x,y,13,11,2,'#FFF4DA',U(0,90))
s+=herbs(55,98)
save('06-shakshuka',cloth('#C9B98F','#D6C8A2')+pan('#BF3A1C',s))
# 7 Spaghetti Bolognese
s=''
for i in range(75):
    q=U(18,92);t=U(0,6.28);w=U(1.2,3);a=(200+q*math.cos(t),150+q*math.sin(t));b=(200+q*math.cos(t+w),150+q*math.sin(t+w));k=q*1.25
    m=(200+k*math.cos(t+w/2),150+k*math.sin(t+w/2));d=f'M{a[0]:.1f} {a[1]:.1f}Q{m[0]:.1f} {m[1]:.1f} {b[0]:.1f} {b[1]:.1f}'
    s+=P(d,'none','#C98F3A',8.5)+P(d,'none',R.choice(['#F3D37C','#EFC766','#F8DF9C']),5.5)
o='M146 140C146 100 186 88 214 98C250 98 266 134 252 160C246 196 200 206 176 194C146 190 132 166 146 140Z'
s+=f'<g transform="translate(3 5)" opacity=".25">{P(o,D)}</g>'+P(o,'#A8321A')
for x,y in pts(58,50,10.5,200,149): s+=el(x,y+1.5,7,5.5,'#5E1D08',0,'opacity=".5"')+el(x,y,7,5.5,R.choice(['#8A3E1C','#9C4A26','#7A3316']),U(0,180))+c(x-2,y-2,1.8,'#C9764A')
for x,y in pts(26,46,11,200,146): s+=rr(x,y,11,2.6,1.3,'#FFF4DA',U(0,180))
s+=leaf(194,142,1.1,-35)+leaf(213,146,1,45)
save('07-spaghetti-bolognese',wood('#6A7341','#59622F')+fork(366,84,8)+plate(s))
# 8 Pfannkuchen mit Beeren
s=''
for i,(dx,dy) in enumerate(((10,14),(-6,8),(4,1),(-2,-6))): s+=el(200+dx+3,150+dy+6,86,82,D,0,'opacity=".18"')+el(200+dx,150+dy,86,82,'#F0CB7C')+el(199+dx,148+dy,82,78,'#C98A3A')+el(198+dx,146+dy,74,70,'#DBA04C')
s+=P('M150 112C176 86 226 90 246 118C262 142 254 164 262 190C264 204 250 206 247 192C240 172 226 186 222 204C218 216 206 212 207 198C206 178 186 190 170 180C142 168 134 134 150 112Z','#A9601F',e='opacity=".75"')
s+=rr(203,141,34,30,5,D,12,'opacity=".25"')+rr(200,136,34,30,5,'#F3D37C',12)+rr(198,134,27,22,4,'#FBE9AE',12)
for x,y in((150,128),(168,164),(244,140),(228,172),(192,184),(182,102)): s+=c(x+2,y+3,11,D,'opacity=".25"')+c(x,y,11,'#46527E')+c(x,y,4,'#2C3458')+c(x-4,y-4,3,'#8995BD')
for x,y in((158,146),(236,116),(250,164),(206,194)):
    s+=c(x+2,y+3,13,D,'opacity=".22"')+c(x,y,12,'#B72C45')+''.join(c(x+7*math.cos(t),y+7*math.sin(t),4.2,'#DB5068') for t in(0,1.05,2.1,3.14,4.2,5.2))+c(x,y,4,'#8C1C33')
s+=leaf(214,116,.8,30)+leaf(200,112,.7,-40)
save('08-pfannkuchen',cloth('#97A567','#A9B67C')+fork(36,90,-6)+plate(s))
# 9 Pizza Margherita
s=c(208,162,128,D,'opacity=".25"')+c(200,150,128,'#C98A3A')+c(198,148,124,'#E5B565')
for t in range(16): s+=el(200+117*math.cos(t*.39+.1),150+117*math.sin(t*.39+.1),U(5,12),U(3,6),R.choice(['#A9601F','#C27A26','#8A4A1C']),t*22,'opacity=".7"')
s+=c(200,150,106,'#C5381C')+c(199,149,100,'#D94E2A')
for x,y in pts(11,82,42):
    q=' '.join(f'{x+U(15,24)*math.cos(t*.9):.1f},{y+U(14,21)*math.sin(t*.9):.1f}' for t in range(7));s+=f'<polygon points="{q}" fill="#F6DFA6" stroke="#F6DFA6" stroke-width="9" stroke-linejoin="round"/>'+el(x-1,y-1,12,10,'#FFF8E4')+c(x+5,y+4,3,'#D99A45','opacity=".7"')
for x,y in pts(6,76,50): s+=leaf(x,y,1.15,U(0,360))
s+=''.join(P(f'M{200-128*math.cos(a):.1f} {150-128*math.sin(a):.1f}L{200+128*math.cos(a):.1f} {150+128*math.sin(a):.1f}','none','#7A2B12',2.4,'opacity=".55"') for a in(.4,1.18,1.97,2.75))
save('09-pizza-margherita',wood('#8B5A33','#74482A')+s+leaf(362,262,1.3,-50)+leaf(34,40,1.3,40))
# 10 Rinderroulade, Rotkohl, Klöße
s=P('M124 134C150 112 244 108 268 132C290 158 262 186 214 184C160 188 108 166 124 134Z','#8A4A1C')+P('M140 138C170 124 220 122 246 134','none','#B9753A',7,'opacity=".7"')
for x,y,a in((170,134,-10),(228,140,8)):
    s+=rr(x+4,y+7,74,40,18,D,a,'opacity=".3"')+rr(x,y,74,40,18,'#5A2C14',a)+rr(x-1,y-3,66,28,13,'#7D4420',a)+''.join(rr(x+u*math.cos(math.radians(a)),y+u*math.sin(math.radians(a)),3,40,1.5,'#EAD9B4',a) for u in(-16,12))
for x,y in((146,204),(190,220)): s+=sh(x,y,29,28)+el(x,y,29,28,'#E3CB8E')+el(x-2,y-3,25,23,'#F6E6B8')+el(x-9,y-11,8,5,'#FFF8E0',-30)
for x,y in pts(70,36,7,244,206): s+=P(f'M{x-9:.1f} {y:.1f}q9 {U(-12,12):.1f} 18 0','none',R.choice(['#6E2350','#8C3468','#A9508A','#571A3F']),4,f'transform="rotate({U(0,180):.0f} {x:.1f} {y:.1f})"')
s+=herbs(12,40,168,210)+leaf(196,92,.9,60)+leaf(214,94,.8,110)
save('10-rinderroulade',cloth('#C9B98F','#D6C8A2')+plate(s))

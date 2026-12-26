"""Readable assembly drawing (A4 portrait): every part's outline, pads, reference and pin-1 dot. Usage: board.kicad_pcb out.pdf"""
import re,math,sys
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor as C
def parse(s):
    st=[[]]
    for m in re.finditer(r'"((?:[^"\\]|\\.)*)"|([()])|([^\s()"]+)',s):
        if m[2]=='(': st.append([])
        elif m[2]==')': x=st.pop(); st[-1].append(x)
        else: st[-1].append(m[1] if m[1] is not None else m[3])
    return st[0][0]
G=lambda t,k:[x for x in t if isinstance(x,list) and x and x[0]==k]
N=lambda t:[float(v) for v in t[1:] if re.match(r'^-?[\d.]+$',str(v))]
b=parse(open(sys.argv[1]).read()); W,H=25.4,84.0
fp=[]
for f in G(b,'footprint'):
    ref=[p[2] for p in G(f,'property') if p[1]=='Reference'][0]
    t=G(f,'transform')
    x,y=N(G(t[0],'translate')[0])[:2] if t else N(G(f,'at')[0])[:2]
    r=(N(G(t[0],'rotate')[0])[0] if G(t[0],'rotate') else 0) if t else (N(G(f,'at')[0])+[0,0,0])[2]
    a=math.radians(r); q=lambda p:(x+p[0]*math.cos(a)+p[1]*math.sin(a),y-p[0]*math.sin(a)+p[1]*math.cos(a))
    back=G(f,'layer')[0][1]=='B.Cu'
    pads=[]
    for p in G(f,'pad'):
        o=(N(G(p,'at')[0])+[0])[:3]; s=N(G(p,'size')[0])
        loc=[(i*s[0]/2,j*s[1]/2) for i,j in((-1,-1),(1,-1),(1,1),(-1,1))]
        pa=math.radians(o[2]); c=q(o[:2])
        pads.append((p[1],[(c[0]+u*math.cos(pa)+v*math.sin(pa),c[1]-u*math.sin(pa)+v*math.cos(pa)) for u,v in loc],c,G(p,'layers')[0]))
    lines=[(q(N(G(l,'start')[0])),q(N(G(l,'end')[0]))) for l in G(f,'fp_line') if G(l,'layer')[0][1] in('F.Fab','B.Fab')]
    fp.append((ref,(x,y),pads,lines,back))
S=3.05*72/25.4; pw,ph=A4; ox=(pw-W*S)/2; oy=(ph-H*S)/2-14
c=canvas.Canvas(sys.argv[2],pagesize=A4)
def page(title,sub,back):
    X=lambda p:(ox+(W-p[0] if back else p[0])*S,ph-(oy+28+p[1]*S)+0)
    c.setFont('Helvetica-Bold',13);c.drawString(36,ph-30,title);c.setFont('Helvetica',8)
    for i,s in enumerate(sub):c.drawString(36,ph-43-10*i,s)
    c.setLineWidth(1);c.setStrokeColor(C('#000000'));p0=X((0,H)) if not back else X((W,H));c.roundRect(p0[0],p0[1],W*S,H*S,1.5*S)
    for ref,at,pads,lines,bk in fp:
        if bk!=back: continue
        c.setLineWidth(.35);c.setStrokeColor(C('#999999'));c.setFillColor(C('#e8e8e8'))
        for n,poly,ctr,ly in pads:
            if True:
                pt=c.beginPath();pt.moveTo(*X(poly[0]));[pt.lineTo(*X(k)) for k in poly[1:]];pt.close();c.drawPath(pt,fill=1)
        c.setStrokeColor(C('#1f4e78'));c.setLineWidth(.6)
        for s,e in lines:c.line(*X(s),*X(e))
        if ref[0] in 'UJDLY' :
            for n,poly,ctr,ly in pads:
                if n=='1':c.setFillColor(C('#d00000'));c.circle(*X(ctr),1.6,stroke=0,fill=1);break
    for ref,at,pads,lines,bk in fp:
        if bk!=back: continue
        small=ref[0] in 'RC' or ref in('L2','L1','D1','D2','D3') ; fs=5.6 if small else 9
        if ref in('J6','J7'):at=(at[0],at[1]+19)
        if ref=='J2' or ref=='J5':at=(3.0,at[1])
        c.setFont('Helvetica-Bold',fs);w=c.stringWidth(ref,'Helvetica-Bold',fs);x,y=X(at)
        c.saveState();c.translate(x,y)
        ys=[k[1] for q_ in pads for k in q_[1]];xs=[k[0] for q_ in pads for k in q_[1]]
        if small and max(ys)-min(ys)>max(xs)-min(xs):c.rotate(90)
        c.setFillColor(C('#ffffff'),alpha=.8);c.rect(-w/2-.5,-fs*.38,w+1,fs*.8,stroke=0,fill=1);c.setFillColor(C('#000000'),alpha=1);c.drawCentredString(0,-fs*.35,ref);c.restoreState()
    c.showPage()
page('Kestrel RP2350 rev A - assembly drawing, TOP side',['Red dot = pin 1. LEDs D1, D2: pin 1 = cathode. L2 is polarised: marking dot at pin 1. All SMD parts are on this side.'],False)
page('Kestrel RP2350 rev A - assembly drawing, BOTTOM side (seen from below)',['J6, J7: through-hole headers inserted from THIS side, pins pointing away from the board; solder on the TOP side.'],True)
c.save()

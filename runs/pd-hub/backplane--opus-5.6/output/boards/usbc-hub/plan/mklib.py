# generates project-library source text (symbols and footprints) from datasheet tables
import uuid
OUT='/tmp/work/lib/'
U=1.27
def prop(n,v,x,y,hide=False,just=None):
    return f'(property "{n}" "{v}" (at {x} {y} 0) {"(hide yes) " if hide else ""}(effects (font (size 1.27 1.27)){" (justify "+just+")" if just else ""}))'
def sym(name,ref,fp,ds,desc,w,h,pins,mfr=''):
    # pins: (num,name,type,side,pos,hidden) ; units of 1.27, y down from the centre
    X=w*U; Y=h*U
    s=f'(symbol "{name}" (pin_names (offset 1.016)) (exclude_from_sim no) (in_bom yes) (on_board yes)\n'
    if any(p[3]=='T' and p[4]==0 for p in pins): s+=prop('Reference',ref,-X,round(Y+1.27,2),just='left')+prop('Value',name,1.5,round(Y+1.27,2),just='left')
    else: s+=prop('Reference',ref,-X,round(Y+1.27,2),just='left')+prop('Value',name,-X,round(-Y-1.27,2) if not any(p[3]=='B' and p[4]*U<-X+12 for p in pins) else round(Y+3.3,2),just='left')
    s+=prop('Footprint',fp,0,0,True)+prop('Datasheet',ds,0,0,True)+prop('Description',desc,0,0,True)
    s+=f'(symbol "{name}_0_1" (rectangle (start {-X:.3f} {Y:.3f}) (end {X:.3f} {-Y:.3f}) (stroke (width 0.254) (type default)) (fill (type background))))\n(symbol "{name}_1_1"\n'
    for p in pins:
        num,nm,t,side,pos=p[:5]; hid=len(p)>5 and p[5]
        L=2.54
        at={'L':(-X-L,-pos*U,0),'R':(X+L,-pos*U,180),'T':(pos*U,Y+L,270),'B':(pos*U,-Y-L,90)}[side]
        s+=f'(pin {t} line (at {at[0]:.3f} {at[1]:.3f} {at[2]}) (length {L}) {"(hide yes) " if hid else ""}(name "{nm}" (effects (font (size 1.27 1.27)))) (number "{num}" (effects (font (size 1.27 1.27)))))\n'
    return s+'))\n'
S=[]
# ---- USB7206C
L=[];R=[];y=-48
def add(lst,items,gap=2):
    global y
    for num,nm,t in items:
        lst.append((num,nm,t,'L' if lst is L else 'R',y)); y+=2
    y+=gap
add(L,[('89','USB2UP_DP','bidirectional'),('90','USB2UP_DM','bidirectional'),('91','USB3UP_TXDP','output'),('92','USB3UP_TXDM','output'),('94','USB3UP_RXDP','input'),('95','USB3UP_RXDM','input')])
add(L,[('2','VBUS_DET','input'),('1','RESET_N','input')])
add(L,[('98','XTALI','input'),('97','XTALO','output')])
add(L,[('100','RBIAS','passive'),('96','ATEST','output')])
add(L,[('69','SPI_CE_N/CFG_NON_REM','input'),('70','SPI_D0/CFG_BC_EN','input'),('21','CFG_STRAP1','input'),('22','CFG_STRAP2','input'),('23','CFG_STRAP3','input'),('24','TESTEN','input')])
add(L,[('63','TEST1','input'),('64','TEST2','input'),('65','TEST3','input')])
add(L,[('44','PF3','bidirectional'),('45','PF4','bidirectional'),('46','PF5','bidirectional'),('47','PF6','bidirectional')],4)
add(L,[('48','PF7','bidirectional'),('61','PF18','bidirectional'),('66','PF19','bidirectional'),('68','SPI_CLK/PF21','bidirectional')],4)
add(L,[('71','SPI_D1/PF23','bidirectional'),('72','SPI_D2/PF24','bidirectional'),('73','SPI_D3/PF25','bidirectional'),('74','PF29','bidirectional')],4)
add(L,[('75','PF26','bidirectional'),('76','PF27','bidirectional'),('3','PF31','bidirectional')])
endL=y
y=-48
P={1:(5,6,7,8,10,11),2:(14,15,16,17,19,20),3:(27,28,29,30,32,33),4:(34,35,36,37,39,40),5:(81,82,83,84,86,87)}
for i,(a,b,c,d,e,f) in P.items():
    t='input' if i==5 else 'bidirectional'   # port 5: D+/D- used as PRT_DIS straps
    add(R,[(a,f'USB2DN_DP{i}',t),(b,f'USB2DN_DM{i}',t),(c,f'USB3DN_TXDP{i}','output'),(d,f'USB3DN_TXDM{i}','output'),(e,f'USB3DN_RXDP{i}','input'),(f,f'USB3DN_RXDM{i}','input')])
add(R,[('42','USB2DN_DP6','bidirectional'),('41','USB2DN_DM6','bidirectional')])
add(R,[('60','PRT_CTL1/PF17','bidirectional'),('59','PRT_CTL2/PF16','bidirectional'),('58','PRT_CTL3/PF15','bidirectional'),('57','PRT_CTL4/PF14','bidirectional'),('56','PRT_CTL5/PF13','bidirectional'),('77','PRT_CTL6/PF28','bidirectional')],0)
add(R,[('49','PF8','bidirectional'),('50','PF9','bidirectional'),('51','PF10','bidirectional'),('52','PF11','bidirectional'),('54','PF12','bidirectional')])
endR=y
T=[('26','VDD33','power_in','T',-4)]+[(str(n),'VDD33','passive','T',-4,True) for n in (43,53,62,67,79,88,99)]
T+=[('9','VCORE','power_in','T',4)]+[(str(n),'VCORE','passive','T',4,True) for n in (18,25,31,38,55,78,85,93)]
B=[('101','VSS','power_in','B',0)]+[(str(n),'NC','no_connect','B',-8+2*i) for i,n in enumerate((4,12,13))]+[('80','NC','no_connect','B',8)]
h=52
print('L end',endL,'R end',endR)
S.append(sym('USB7206C','U','Package_DFN_QFN:VQFN-100-1EP_12x12mm_P0.4mm_EP8x8mm_ThermalVias','https://ww1.microchip.com/downloads/aemDocuments/documents/UNG/ProductDocuments/DataSheets/USB7206C-Data-Sheet-DS00003850.pdf','6-port USB 3.2 Gen 2 hub controller (five Gen 2 downstream ports + one USB 2.0), VQFN-100',18,max(endL,endR,52)-1 if False else 54,L+R+T+B))
# ---- mux
def g(nums,nm,side,pos): return [(str(nums[0]),nm,'power_in',side,pos)]+[(str(n),nm,'passive',side,pos,True) for n in nums[1:]]
S.append(sym('HD3SS3212','U','Package_DFN_QFN:DHVQFN-20-1EP_2.5x4.5mm_P0.5mm_EP1x3mm','https://www.ti.com/lit/ds/symlink/hd3ss3212.pdf','2:1 differential 10 Gb/s mux/demux for USB Type-C, VQFN-20',8,12,
 [('3','A0+','passive','L',-8),('4','A0-','passive','L',-6),('7','A1+','passive','L',-2),('8','A1-','passive','L',0),('9','SEL','input','L',6),('2','~{OE}','input','L',8),
  ('19','B0+','passive','R',-10),('18','B0-','passive','R',-8),('17','B1+','passive','R',-4),('16','B1-','passive','R',-2),('15','C0+','passive','R',2),('14','C0-','passive','R',4),('13','C1+','passive','R',8),('12','C1-','passive','R',10),
  ('6','VCC','power_in','T',0),('1','NC','no_connect','B',-4),('10','NC','no_connect','B',-6)]+g((5,11,20,21),'GND','B',0)))
S.append(sym('TCPP01-M12','U','Package_DFN_QFN:QFN-12-1EP_3x3mm_P0.5mm_EP1.65x1.65mm','https://www.st.com/resource/en/datasheet/tcpp01-m12.pdf','USB Type-C sink port protection, OVP on VBUS and CC, dead battery Rd, QFN-12',8,10,
 [('8','IN_GD','power_in','L',-8),('6','VBUS_CTRL','input','L',-4),('7','CC1c','bidirectional','L',2),('9','CC2c','bidirectional','L',4),
  ('5','GATE','output','R',-8),('4','SOURCE','passive','R',-6),('10','~{DB}','input','R',-2),('11','~{FLT}','open_collector','R',0),('3','CC1','bidirectional','R',4),('1','CC2','bidirectional','R',6),
  ('12','VCC','power_in','T',0)]+g((2,13),'GND','B',0)))
S.append(sym('TPS259470A','U','hub:Texas_RPW0010A_VQFN-HR-10_2x2mm','https://www.ti.com/lit/ds/symlink/tps25947.pdf','23 V 28 mohm eFuse with true reverse current blocking, adjustable OVLO, auto-retry, VQFN-HR-10',8,8,
 [('5','IN','power_in','L',-6),('1','EN/UVLO','input','L',-2),('2','OVLO','input','L',2),
  ('6','OUT','power_out','R',-6),('3','AUXOFF','open_collector','R',-2),('4','~{FLT}','open_collector','R',0),('9','ILM','passive','R',4),
  ('7','dVdt','passive','B',-4),('8','GND','power_in','B',0),('10','ITIMER','passive','B',4)]))
S.append(sym('TPS56637','U','hub:Texas_RPA0010A_VQFN-HR-10_3x3mm','https://www.ti.com/lit/ds/symlink/tps56637.pdf','4.5-28 V input, 6 A synchronous step-down converter, 500 kHz, VQFN-HR-10',8,8,
 [('8','VIN','power_in','L',-6),('1','EN','input','L',-2),('10','MODE','input','L',2),('5','NC','no_connect','L',6),
  ('7','BOOT','passive','R',-6),('6','SW','power_out','R',-2),('2','FB','input','R',2),('4','PG','open_collector','R',6),
  ('3','AGND','power_in','B',-2),('9','PGND','power_in','B',2)]))
S.append(sym('TPS2553DBV','U','Package_TO_SOT_SMD:SOT-23-6','https://www.ti.com/lit/ds/symlink/tps2553.pdf','Adjustable current-limited USB power switch, active-high enable, SOT-23-6',8,6,
 [('1','IN','power_in','L',-4),('3','EN','input','L',0),('5','ILIM','passive','L',4),('6','OUT','power_out','R',-4),('4','~{FAULT}','open_collector','R',0),('2','GND','power_in','B',0)]))
open(OUT+'hub.kicad_sym','w').write('(kicad_symbol_lib (version 20251024) (generator "hub_mklib") (generator_version "10.0")\n'+''.join(S)+')\n')

# ---- footprints
def pad(n,x,y,w,h,t='smd',drill=None,shape='roundrect',rr=.05):
    r=min(.25,round(rr/min(w,h),3))
    if t=='smd': return f'(pad "{n}" smd {shape} (at {x} {y}) (size {w} {h}) (layers "F.Cu" "F.Mask" "F.Paste") (roundrect_rratio {r}))\n'
    return f'(pad "{n}" thru_hole {shape} (at {x} {y}) (size {w} {h}) (drill {drill}) (layers "*.Cu" "*.Mask"))\n'
def line(x1,y1,x2,y2,layer,w): return f'(fp_line (start {x1} {y1}) (end {x2} {y2}) (stroke (width {w}) (type solid)) (layer "{layer}"))\n'
def rect(x1,y1,x2,y2,layer,w): return f'(fp_rect (start {x1} {y1}) (end {x2} {y2}) (stroke (width {w}) (type solid)) (fill no) (layer "{layer}"))\n'
def fp(name,desc,tags,body,refy,valy,attr='smd',model=None,cx=0):
    s=f'(footprint "{name}" (version 20251024) (generator "hub_mklib") (layer "F.Cu") (descr "{desc}") (tags "{tags}")\n'
    s+=f'(property "Reference" "REF**" (at {cx} {refy} 0) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.15))))\n'
    s+=f'(property "Value" "{name}" (at {cx} {valy} 0) (layer "F.Fab") (effects (font (size 0.8 0.8) (thickness 0.12))))\n'
    s+=f'(attr {attr})\n'+body+f'(fp_text user "${{REFERENCE}}" (at {cx} 0 0) (layer "F.Fab") (effects (font (size 0.5 0.5) (thickness 0.08))))\n'
    if model: s+=f'(model "{model[0]}" (offset (xyz {model[1]})) (scale (xyz {model[2]})) (rotate (xyz {model[3]})))\n'
    open(OUT+f'hub.pretty/{name}.kicad_mod','w').write(s+')\n')
def body(a,b,cy=.25,pin1=True):
    s=rect(-a-cy,-b-cy,a+cy,b+cy,'F.CrtYd',.05)
    s+=line(-a+.4,-b,a,-b,'F.Fab',.1)+line(a,-b,a,b,'F.Fab',.1)+line(a,b,-a,b,'F.Fab',.1)+line(-a,b,-a,-b+.4,'F.Fab',.1)+line(-a,-b+.4,-a+.4,-b,'F.Fab',.1)
    return s
def dot(x,y): return f'(fp_circle (center {x} {y}) (end {x+.1} {y}) (stroke (width 0.2) (type solid)) (fill solid) (layer "F.SilkS"))\n'
# TPS56637 RPA0010A, TI drawing 4224047
b=''.join(pad(n,-1.4,y,.6,.25) for n,y in ((1,-.75),(2,-.25),(3,.25),(4,.75)))
b+=pad(5,-.93,1.4,.25,.6)+pad(10,-.93,-1.4,.25,.6)+pad(9,-.21,-.65,.4,2.1)+pad(6,.37,.85,.25,1.7)+pad(7,.87,1.4,.25,.6)+pad(8,.95,-.65,.4,2.1)
b+=''.join(pad(8,1.36,y,.7,.25) for y in (-.75,-.25,.25))
b+=body(1.5,1.5,.45)+dot(-1.95,-1.3)+line(1.62,1.0,1.62,1.62,'F.SilkS',.12)+line(1.62,1.62,1.2,1.62,'F.SilkS',.12)+line(-1.62,1.1,-1.62,1.62,'F.SilkS',.12)+line(-1.62,1.62,-1.25,1.62,'F.SilkS',.12)
fp('Texas_RPA0010A_VQFN-HR-10_3x3mm','TI RPA0010A VQFN-HR-10, 3x3x1mm, land pattern per TI drawing 4224047','VQFN-HR TPS56637',b,-2.6,2.6,model=('${KICAD10_3DMODEL_DIR}/Package_DFN_QFN.3dshapes/QFN-16-1EP_3x3mm_P0.5mm_EP1.45x1.45mm.step','0 0 0','1 1 1','0 0 0'))
# TPS259470 RPW0010A, TI drawing 4225183
b=''
for n,sx,sy in ((1,-1,-1),(4,-1,1),(7,1,1),(10,1,-1)): b+=pad(n,sx*.9,sy*.7,.6,.3)+pad(n,sx*.725,sy*.875,.25,.65)
for n,sx,sy in ((2,-1,-1),(3,-1,1),(8,1,1),(9,1,-1)): b+=pad(n,sx*.9,sy*.225,.6,.25)
b+=pad(5,-.25,0,.3,2.4)+pad(6,.25,0,.3,2.4)+body(1,1,.45)+dot(-1.3,-1.2)
fp('Texas_RPW0010A_VQFN-HR-10_2x2mm','TI RPW0010A VQFN-HR-10, 2x2x1mm, land pattern per TI drawing 4225183','VQFN-HR TPS25947',b,-2.1,2.1,model=('${KICAD10_3DMODEL_DIR}/Package_DFN_QFN.3dshapes/DFN-8_2x2mm_P0.5mm.step','0 0 0','1 1 1','0 0 0'))
# ESDA25P35-1U1M, ST DS14419 fig 14; pin 1 = cathode
b=pad(1,-.625,0,.55,.8)+pad(2,.625,0,.55,.8)+body(.8,.5,.3)+line(-1.15,-.55,-1.15,.55,'F.SilkS',.15)
fp('ST_QFN-2L_1.6x1.0mm','ST QFN-2L 1.6x1.0x0.55mm TVS, footprint per DS14419 fig. 14, pin 1 cathode','TVS ESDA25P35-1U1M',b,-1.4,1.4,model=('${KICAD10_3DMODEL_DIR}/Diode_SMD.3dshapes/D_0603_1608Metric.step','0 0 0','1 1 1','0 0 0'))
# USB-A GSB4111312HR; mouth at -x, board edge x=-13.78
pins={1:(0,0),2:(0,2.5),3:(0,4.5),4:(0,7),5:(1.5,7.5),6:(1.5,5.5),7:(1.5,3.5),8:(1.5,1.5),9:(1.5,-.5)}
b=''.join(pad(n,x,y,1.2,1.2,'th',.7,'rect' if n==1 else 'circle') for n,(x,y) in pins.items())
b+=pad('SH',-2,-3.07,3.45,3.45,'th',2.3,'circle')+pad('SH',-2,10.07,3.45,3.45,'th',2.3,'circle')
b+=rect(-14.3,-5.3,3.0,12.3,'F.CrtYd',.05)+rect(-13.78,-3.7,2.72,10.7,'F.Fab',.1)
b+=line(-13.6,-3.82,-4,-3.82,'F.SilkS',.15)+line(-13.6,10.82,-4,10.82,'F.SilkS',.15)+line(2.84,-3.82,2.84,10.82,'F.SilkS',.15)+line(0,-3.82,2.84,-3.82,'F.SilkS',.15)+line(0,10.82,2.84,10.82,'F.SilkS',.15)+dot(0,-1.2)
b+=line(-13.78,-5,-13.78,12,'Dwgs.User',.1)
fp('USB3_A_Amphenol_GSB4111312HR','Amphenol GSB4111312HR USB 3.2 Gen 2 Type-A receptacle, right angle through hole, mouth at -X, board edge at x=-13.78','USB 3 Type-A Gen2',b,-6,13,attr='through_hole',cx=-6,model=('${KIPRJMOD}/3d/USB3_A_GSB4111312HR.step','0 0 0','1 1 1','0 0 0'))

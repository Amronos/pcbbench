import json
C04='Capacitor_SMD:C_0402_1005Metric';C06='Capacitor_SMD:C_0603_1608Metric';C08='Capacitor_SMD:C_0805_2012Metric';C12='Capacitor_SMD:C_1206_3216Metric';C10='Capacitor_SMD:C_1210_3225Metric';R04='Resistor_SMD:R_0402_1005Metric'
MU='Murata';YA='Yageo'
CAP={'100nF':(C04,'GRM155R71H104KE14D',MU,'C77020'),'220nF':(C04,'GRM155R71A224KE01D',MU,'C180472'),'1nF':(C04,'GRM155R71H102KA01D',MU,'C77018'),
'330pF':(C04,'GRM1555C1H331JA01D',MU,'C76965'),'100pF':(C04,'GRM1555C1H101JA01D',MU,'C77177'),'27pF':(C04,'GRM1555C1H270JA01D',MU,'C3892269'),
'3.3nF':(C04,'GRM155R71H332KA01D',MU,'C85963'),'10nF':(C04,'GRM155R71H103KA88D',MU,'C77019'),'1uF':(C04,'GRM155R61E105KA12D',MU,'C77009'),
'4.7uF':(C06,'GRM188R61E475KE11D',MU,'C90057'),'10uF':(C06,'GRM188R61A106KE69D',MU,'C77044'),'10uF 25V':(C08,'GRM21BR61E106KA73L',MU,'C84416'),
'10uF 50V':(C10,'CL32B106KBJNNNE','Samsung Electro-Mechanics','C138687'),'22uF':(C12,'CL31A226KAHNNNE','Samsung Electro-Mechanics','C12891'),
'2.2uF 50V':(C08,'CC0805KKX7R9BB225',YA,'C125847'),'150uF':('Capacitor_Tantalum_SMD:CP_EIA-3528-21_Kemet-B','6TPE150MAZB','Panasonic','C79110')}
def rmpn(v):
    s=v.rstrip('R') if v.endswith('R') else v
    if v.endswith('R'): code=s.replace('.','R')+('R' if '.' not in s else '')
    else:
        u=v[-1].upper(); n=v[:-1]; code=n.replace('.',u) if '.' in n else n+u
    return 'RC0402FR-07'+code+'L'
class B:
    def __init__(s,title,color): s.d=dict(title=title,color=color,parts=[],wires=[],power=[],labels=[],nc=[],flags=[])
    def p(s,ref,lib,val,x,y,fp=None,mpn=None,mfr=None,lcsc=None,**k):
        e=dict(ref=ref,lib=lib,value=val,at=[x,y],fp=fp,mpn=mpn or 'N/A',fields={})
        if mfr: e['fields']['Manufacturer']=mfr
        if lcsc: e['fields']['LCSC']=lcsc
        e.update(k); s.d['parts'].append(e)
    def c(s,ref,val,x,y,**k):
        f,m,mf,l=CAP[val]; s.p(ref,'Device:C_Polarized_Small' if val=='150uF' else 'Device:C_Small',val,x,y,f,m,mf,l,**k)
    def r(s,ref,val,x,y,**k):
        if val=='7mR': s.p(ref,'Device:R_Small_US','7mR 1W',x,y,'Resistor_SMD:R_1206_3216Metric','PMR18EZPFU7L00','ROHM','C5374826',**k)
        else: s.p(ref,'Device:R_Small_US',val,x,y,R04,rmpn(val),YA,**k)
    def w(s,*pts): s.d['wires'].append([list(p) if isinstance(p,tuple) else p for p in pts])
    def v(s,where,net,**k):
        e=dict(net=net,**k); e['at' if isinstance(where,tuple) else 'pin']=list(where) if isinstance(where,tuple) else where; s.d['power'].append(e)
    def l(s,where,net,d=None,**k):
        e=dict(net=net,**k); e['at' if isinstance(where,tuple) else 'pin']=list(where) if isinstance(where,tuple) else where
        if d: e['dir']=d
        s.d['labels'].append(e)
    def nc(s,*a): s.d['nc']+=a
    def bank(s,items,x,y,net,step=8,flag=False):
        # items [(ref,val)]: capacitors between a rail wire and a ground wire
        xs=[x+i*step for i in range(len(items))]
        for (ref,val),xx in zip(items,xs): s.c(ref,val,xx,y)
        for (a,_),(b,_) in zip(items,items[1:]):
            s.w(a+'.1',b+'.1'); s.w(a+'.2',b+'.2')
        if net: s.v(items[0][0]+'.1',net)
        s.v(items[0][0]+'.2','GND')
ESD='Power_Protection:TPD4E02B04DQA';ESD2='Power_Protection:TPD4E05U06DQA';UF='Package_SON:USON-10_2.5x1.0mm_P0.5mm'
blocks=[]
Z='Device:D_Zener_Small'
def fet(b,ref,x,y,**k): b.p(ref,'Transistor_FET:CSD17577Q3A','CSD17578Q3A',x,y,'Package_SON:VSON-8_3.3x3.3mm_P0.65mm_NexFET','CSD17578Q3A','Texas Instruments','C205986',**k)
def tvs(b,ref,x,y): b.p(ref,Z,'ESDA25P35-1U1M',x,y,'hub:ST_QFN-2L_1.6x1.0mm','ESDA25P35-1U1M','STMicroelectronics','C1974707',rot=270,text='left')
# ================= charger input
b=B('CHARGER USB-C INPUT (SINK, UP TO 20 V 5 A)','red');blocks.append(b)
b.p('J2','Connector:USB_C_Receptacle_USB2.0_16P','CHARGER',0,0,'Connector_USB:USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal','USB4105-GF-A','GCT','C3020560')
b.nc('J2.A7','J2.B7','J2.A6','J2.B6','J2.A8','J2.B8')
b.w('J2.SH',(-6,20),(0,20),'J2.A1');b.v((0,20),'GND')
b.l('J2.A5','CHG_CC1C');b.l('J2.B5','CHG_CC2C')
tvs(b,'D1',44,-10);b.c('C1','2.2uF 50V',50,-10);b.c('C2','100nF',62,-10)
b.w('J2.A4','D1.1');b.w('D1.1','C1.1');b.w('C1.1','C2.1')
for q in ('D1.2','C1.2','C2.2'): b.v(q,'GND')
b.v((20,-12),'VBUS_CHG');b.d['flags'].append([34,-12])
b.r('R1','10k',70,-8);b.r('R2','604R',70,0)
b.w('C2.1',(70,-12),'R1.1');b.w('R1.2','R2.1');b.v('R2.2','GND')
b.p('U10','hub:TCPP01-M12','TCPP01-M12',90,8,'Package_DFN_QFN:QFN-12-1EP_3x3mm_P0.5mm_EP1.65x1.65mm','TCPP01-M12','STMicroelectronics','C1121848')
b.w((70,-12),(80,-12),'U10.8');b.w((70,-4),(76,-4),(76,4),'U10.6')
b.l('U10.7','CHG_CC1C');b.l('U10.9','CHG_CC2C')
b.c('C3','330pF',50,14);b.c('C4','330pF',50,26);b.l('C3.1','CHG_CC1C','left') if 0 else None
b.l((50,12),'CHG_CC1C','left');b.l((50,24),'CHG_CC2C','left');b.v('C3.2','GND');b.v('C4.2','GND')
b.v('U10.12','+3V3');b.v('U10.2','GND')
fet(b,'Q1',108,-10,rot=90,text='above')
b.w((80,-12),'Q1.5');b.w('U10.5',(108,0),'Q1.4');b.w('U10.4',(116,2),(116,-12),'Q1.1');b.v((122,-12),'VSYS');b.w((116,-12),(130,-12));b.d['flags'].append([130,-12])
b.l('U10.10','TCPP01_DB');b.l('U10.11','TCPP01_FLT');b.l('U10.3','CHG_CC1');b.l('U10.1','CHG_CC2')
b.c('C5','100nF',126,14);b.v('C5.1','+3V3');b.v('C5.2','GND')
# ================= upstream power path
b=B('UPSTREAM POWER PATH: SOURCES VBUS_UP TO THE LAPTOP (OCP 6 A, OVP 22 V)','red');blocks.append(b)
b.p('U11','Interface_USB:TCPP03-M20','TCPP03-M20',0,0,'Package_DFN_QFN:TQFN-20-1EP_4x4mm_P0.5mm_EP2.1x2.1mm','TCPP03-M20','STMicroelectronics','C3662955')
b.r('R3','7mR',-20,-30,rot=90)
b.w('R3.2',(-14,-30),(-14,-16),'U11.10');b.w('R3.1',(-26,-30),(-26,-12),'U11.9')
b.r('R4','10k',-34,-12,text='left');b.r('R5','560R',-34,-4,text='left')
b.w((-26,-30),(-34,-30),'R4.1');b.w('R4.2','R5.1');b.w((-34,-8),'U11.11');b.v('R5.2','GND')
b.c('C6','2.2uF 50V',-46,-28);tvs(b,'D2',-58,-28)
b.w((-34,-30),'C6.1');b.w('C6.1','D2.1');b.w('D2.1',(-74,-30));b.d['flags'].append([-74,-30]);b.v((-66,-30),'VBUS_UP');b.v('C6.2','GND');b.v('D2.2','GND')
b.l('U11.15','UP_CC1C');b.l('U11.13','UP_CC2C')
b.c('C7','100nF',-14,10,text='left');b.w('U11.14',(-14,6),'C7.1');b.v('C7.2','GND')
b.c('C8','330pF',-40,10);b.c('C9','330pF',-40,22);b.l((-40,8),'UP_CC1C','left');b.l((-40,20),'UP_CC2C','left');b.v('C8.2','GND');b.v('C9.2','GND')
fet(b,'Q2',20,-28,rot=90,text='above');fet(b,'Q3',38,-36,mirror='y',text='left')
b.w((-14,-30),'Q2.5');b.w('Q2.1',(36,-30),'Q3.1');b.w('U11.5',(20,-18),'Q2.4');b.w((20,-18),(44,-18),(44,-36),'Q3.4');b.w('U11.6',(28,-16),(28,-30))
b.v('Q3.5','VSYS')
b.v('U11.2','+5V');b.v((0,22),'GND');b.nc('U11.7','U11.8')
b.l('U11.19','TCPP03_FLG');b.l('U11.4','UP_IANA');b.l('U11.1','UP_CC1');b.l('U11.3','UP_CC2');b.l('U11.18','I2C_SCL');b.l('U11.17','I2C_SDA')
b.w('U11.16',(14,12),(14,22),(0,22),'U11.12');b.w('U11.20',(18,16));b.l((18,16),'TCPP03_EN','right')
b.c('C10','100nF',34,8);b.v('C10.1','+5V');b.v('C10.2','GND')
# ================= eFuses
def efuse(n,title,ref,vin,vout,Rs,Cs,zen,ov,mon,incaps):
    b=B(title,'orange');blocks.append(b)
    b.p(ref,'hub:TPS259470A','TPS259470A',0,0,'hub:Texas_RPW0010A_VQFN-HR-10_2x2mm','TPS259470ARPWR','Texas Instruments','C3662799',text='above')
    b.r(Rs[0],'470k',-18,-4,text='right');b.p(zen,Z,'5.1V',-26,0,'Diode_SMD:D_SOD-323','BZT52C5V1S-7-F','Diodes Incorporated','C151348',rot=270,text='left')
    b.w(ref+'.1',Rs[0]+'.2');b.w(Rs[0]+'.2',zen+'.1');b.v(zen+'.2','GND')
    xs=[-38-8*i for i in range(len(incaps))]
    prev=(-18,-6)
    b.w(ref+'.5',Rs[0]+'.1')
    for (r,v),x in zip(incaps,xs):
        b.c(r,v,x,-4,text='left'); b.w(prev,r+'.1'); prev=r+'.1'; b.v(r+'.2','GND')
    b.v(prev,vin) if incaps else (b.w(prev,(-34,-6)),b.v((-34,-6),vin))
    b.r(Rs[1],ov[0],-32,14,text='left');b.r(Rs[2],ov[1],-32,18,text='left');b.v(Rs[1]+'.1',vin);b.v(Rs[2]+'.2','GND')
    b.w(Rs[1]+'.2',(-14,16),(-14,2),ref+'.2')
    b.c(Cs[0],'3.3nF',-4,16,text='left');b.c(Cs[1],'10nF',4,16);b.w(ref+'.7',Cs[0]+'.1');b.w(ref+'.10',Cs[1]+'.1')
    b.v(Cs[0]+'.2','GND');b.v(Cs[1]+'.2','GND');b.v(ref+'.8','GND')
    b.w(ref+'.6',(22,-6));b.v((22,-6),vout)
    b.nc(ref+'.3');b.l(ref+'.4','EFUSE_FLT')
    b.r(Rs[3],'1.1k',16,6);b.w(ref+'.9',(16,4));b.v(Rs[3]+'.2','GND')
    b.r(Rs[4],'10k',26,4,rot=90);b.w((16,4),Rs[4]+'.1');b.c(Cs[2],'10nF',34,6,text='left');b.w(Rs[4]+'.2',(34,4));b.v(Cs[2]+'.2','GND');b.l((34,4),mon,'right')
efuse(1,'EFUSE 1: CHARGER POWER TO THE HUB (3 A, OVLO 23 V)','U12','VSYS','VIN_BUCK',['R6','R7','R8','R9','R10'],['C11','C12','C13'],'D3',('1M','54.9k'),'ISYS_MON',[('C14','100nF'),('C15','10uF 50V')])
efuse(2,'EFUSE 2: LAPTOP POWER TO THE HUB (3 A, OVLO 6 V, BLOCKS REVERSE)','U13','VBUS_UP','+5V',['R11','R12','R13','R14','R15'],['C16','C17','C18'],'D4',('402k','100k'),'IUP_MON',[('C19','100nF')])
# ================= buck
b=B('5 V 6 A BUCK','orange');blocks.append(b)
b.p('U14','hub:TPS56637','TPS56637',0,0,'hub:Texas_RPA0010A_VQFN-HR-10_3x3mm','TPS56637RPAR','Texas Instruments','C841386',text='above')
b.bank([('C20','10uF 50V'),('C21','10uF 50V'),('C22','100nF')],-38,-4,'VIN_BUCK',step=10);b.w('C22.1','U14.8')
b.nc('U14.1','U14.5');b.v('U14.10','GND');b.w('U14.3',(-2,12),(2,12),'U14.9');b.v((2,12),'GND')
b.c('C23','100nF',16,-4);b.w('U14.7','C23.1');b.w('U14.6','C23.2')
b.p('L1','Device:L_Small','3.3uH',26,-2,'Inductor_SMD:L_Vishay_IHLP-2525','IHLP2525CZER3R3M01','Vishay','C506574',rot=90)
b.w('C23.2','L1.1');b.w('L1.2',(32,-2),(32,-10),(38,-10))
b.r('R16','75k',38,-4);b.r('R17','10k',38,4);b.w((38,-10),'R16.1');b.w('R16.2','R17.1');b.w('U14.2',(38,2));b.v('R17.2','GND')
b.c('C24','100pF',50,-8);b.r('R18','20k',50,-2);b.w((38,-10),'C24.1');b.w('C24.2','R18.1');b.w('R18.2',(50,2),(38,2))
b.c('C25','22uF',62,-8);b.w('C24.1','C25.1')
for i,c in enumerate(('C26','C27','C28')): b.c(c,'22uF',70+8*i,-8);b.w('C%d.1'%(25+i),c+'.1');b.w('C%d.2'%(25+i),c+'.2')
b.v('C25.1','+5V');b.v('C25.2','GND')
b.c('C29','150uF',96,-8);b.w('C28.1','C29.1');b.w('C28.2','C29.2');b.w('C29.2',(106,-6));b.d['flags'].append([106,-6])
b.l('U14.4','PG_5V')
# ================= 3V3 and 1V15
def ldc(title,ref,L,R,C,vout,rt,en,pg,cin):
    b=B(title,'orange');blocks.append(b)
    b.p(ref,'Regulator_Switching:TPS62822DLC','TPS62822',0,0,'Package_SON:Texas_VSON-HR-8_1.5x2mm_P0.5mm','TPS62822DLCR','Texas Instruments','C473385',text='above')
    b.c(C[0],'10uF',-32,-4,text='left');b.w(C[0]+'.1',ref+'.7');b.v(C[0]+'.1','+5V');b.v(C[0]+'.2','GND')
    if en: b.l(ref+'.1',en)
    else: b.w(ref+'.1',(-12,-4),(-12,-6))
    b.l(ref+'.8',pg)
    b.w(ref+'.5',(-2,10),(2,10),ref+'.3');b.v((0,10),'GND')
    b.p(L,'Device:L_Small','470nH',16,-6,'Inductor_SMD:L_Murata_DFE201610P','DFE201610E-R47M=P2','Murata','C269773',rot=90)
    b.w(ref+'.6',L+'.1');b.r(R[0],rt,26,-4);b.r(R[1],'100k',26,0);b.w(L+'.2',R[0]+'.1');b.w(ref+'.2',R[0]+'.2');b.v(R[1]+'.2','GND')
    b.c(C[1],'100pF',36,-4);b.w(R[0]+'.1',C[1]+'.1');b.w(R[0]+'.2',C[1]+'.2')
    b.c(C[2],'10uF',46,-4);b.c(C[3],'10uF',54,-4);b.w(C[1]+'.1',C[2]+'.1');b.w(C[2]+'.1',C[3]+'.1');b.w(C[2]+'.2',C[3]+'.2');b.w(C[3]+'.1',(64,-6));b.d['flags'].append([64,-6]);b.v(C[2]+'.1',vout);b.v(C[2]+'.2','GND')
    return b
b=ldc('3.3 V 2 A','U15','L2',['R19','R20'],['C30','C31','C32','C33'],'+3V3','453k',None,'PG_3V3',None)
b.r('R21','100k',-22,8);b.v('R21.1','+3V3');b.l((-22,10),'PG_3V3','left')
b=ldc('1.15 V 2 A HUB CORE, AFTER 3.3 V','U16','L3',['R22','R23'],['C34','C35','C36','C37'],'+1V15','91k','PG_3V3','HUB_RESET_N',None)
b.r('R24','10k',-22,12,text='right');b.c('C38','1uF',-14,16);b.w('R24.2',(-14,14));b.v('R24.1','+3V3');b.v('C38.2','GND');b.l((-22,14),'HUB_RESET_N','left')
# ================= MCU
b=B('USB PD CONTROLLER (2 x UCPD) AND POWER MONITOR','blue');blocks.append(b)
b.p('U9','MCU_ST_STM32G0:STM32G0B1CBTx','STM32G0B1CBT6',0,0,'Package_QFP:LQFP-48_7x7mm_P0.5mm','STM32G0B1CBT6','STMicroelectronics','C2847904')
b.v('U9.5','+3V3');b.nc('U9.8','U9.9','U9.39','U9.41','U9.30','U9.31','U9.1','U9.2','U9.3','U9.29','U9.32','U9.37','U9.42')
b.l('U9.10','MCU_NRST');b.l('U9.38','CHG_CC1');b.l('U9.40','CHG_CC2')
for pn,n in ((11,'VCHG_SENSE'),(12,'VUP_SENSE'),(13,'UP_IANA'),(14,'ISYS_MON'),(15,'IUP_MON'),(16,'C_CHG_HI'),(17,'UP_MUX_SEL'),(18,'HUB_RESET_N'),(28,'UP_CC1'),(33,'DN6_D-'),(34,'DN6_D+'),(35,'SWDIO'),(36,'SWCLK'),
 (19,'LED_CHARGE'),(20,'LED_FAULT'),(21,'PG_5V'),(43,'BOOT_BTN'),(44,'EFUSE_FLT'),(45,'I2C_SCL'),(46,'I2C_SDA'),(22,'TCPP01_DB'),(23,'TCPP01_FLT'),(24,'TCPP03_EN'),(25,'TCPP03_FLG'),(27,'UP_CC2')): b.l('U9.%d'%pn,n)
b.nc('U9.47','U9.48','U9.26')
b.w('U9.4',(0,-40),(2,-40),'U9.6');b.v((2,-40),'+3V3');b.v('U9.7','GND')
b.bank([('C39','100nF'),('C40','100nF'),('C41','100nF'),('C42','4.7uF')],-58,10,'+3V3')
b.c('C43','100nF',-44,-22);b.l((-44,-24),'MCU_NRST','left');b.v('C43.2','GND')
for i,(rr,v,n) in enumerate((('R25','4.7k','I2C_SCL'),('R26','4.7k','I2C_SDA'),('R27','47k','TCPP03_FLG'),('R28','10k','UP_MUX_SEL'))):
    b.r(rr,v,-56,24+6*i,rot=90); b.l((-54,24+6*i),n,'right')
    if i: b.w((-58,24+6*i-6),(-58,24+6*i))
b.w((-58,24),(-64,24));b.v((-64,24),'+3V3')
# dividers
for i,(vn,rt,rb,cc,n) in enumerate((('VBUS_CHG','R29','R30','C44','VCHG_SENSE'),('VBUS_UP','R31','R32','C45','VUP_SENSE'))):
    x=58+30*i
    b.r(rt,'200k',x,-28,text='left');b.r(rb,'27k',x,-22,text='left');b.w(rt+'.2',rb+'.1');b.v(rt+'.1',vn);b.v(rb+'.2','GND')
    b.c(cc,'10nF',x+6,-22);b.w((x,-24),(x+6,-24));b.l((x+6,-24),n,'right');b.v(cc+'.2','GND')
# LEDs
for i,(rr,dd,src,col,m,lc,val) in enumerate((('R33','D5','+3V3','GREEN','LTST-C191KGKT','C125098','1k'),('R34','D6','LED_CHARGE','GREEN','LTST-C191KGKT','C125098','1k'),('R35','D7','LED_FAULT','RED','LTST-C190KRKT','C94869','1k'))):
    y=-2+8*i
    b.r(rr,val,64,y,rot=90);b.p(dd,'Device:LED_Small',['POWER ','CHARGE ','FAULT '][i]+col,76,y,'LED_SMD:LED_0603_1608Metric',m,'Lite-On',lc,rot=180)
    b.w(rr+'.2',dd+'.2')
    if src=='+3V3': b.w((62,y),(56,y));b.v((56,y),'+3V3')
    else: b.l((62,y),src,'left')
    b.w((78,y),(84,y))
    if i: b.w((84,y-8),(84,y))
b.v((84,14),'GND')
b.p('SW1','Switch:SW_Push','DFU',68,26,'Button_Switch_SMD:SW_SPST_TL3342','TL3342F160QG','E-Switch',None,text='above')
b.l('SW1.1','BOOT_BTN');b.v('SW1.2','GND')
b.p('J7','Connector:Conn_ARM_SWD_TagConnect_TC2030-NL','SWD',108,8,'Connector:Tag-Connect_TC2030-IDC-NL_2x03_P1.27mm_Vertical','N/A',text='above')
b.v('J7.1','+3V3');b.v('J7.5','GND');b.l('J7.3','MCU_NRST');b.l('J7.4','SWCLK');b.l('J7.2','SWDIO');b.nc('J7.6')
# ================= hub
b=B('USB 3.2 GEN 2 HUB CONTROLLER','green');blocks.append(b)
b.p('U1','hub:USB7206C','USB7206C',0,0,'Package_DFN_QFN:VQFN-100-1EP_12x12mm_P0.4mm_EP8x8mm_ThermalVias','USB7206C/KDX','Microchip','C3210686')
for pn,n in ((89,'UP_D+'),(90,'UP_D-'),(91,'HUP_TX+'),(92,'HUP_TX-'),(94,'HUP_RX-'),(95,'HUP_RX+'),(2,'HUB_VBUS_DET'),(1,'HUB_RESET_N'),(98,'XTAL_IN'),(97,'XTAL_OUT'),(100,'RBIAS'),(69,'CFG_NON_REM'),(70,'CFG_BC_EN'),(21,'CFG_STRAP1'),(22,'CFG_STRAP2'),(23,'CFG_STRAP3'),(63,'TEST1'),(64,'TEST2'),(65,'TEST3')): b.l('U1.%d'%pn,n)
b.nc('U1.96','U1.4','U1.12','U1.13','U1.80','U1.83','U1.84','U1.56','U1.49','U1.50','U1.51','U1.52','U1.54');b.w('U1.24',(-42,-6));b.v((-42,-6),'GND')
dn={1:(5,6,7,8,10,11),2:(14,15,16,17,19,20),3:(27,28,29,30,32,33),4:(34,35,36,37,39,40)}
for i,(dp,dm,tp,tm,rp,rm) in dn.items():
    inv=i<=2   # RX pairs of the Type-C ports arrive P/N swapped
    for pn,n in ((dp,'D+'),(dm,'D-'),(tp,'TX+'),(tm,'TX-'),(rp,'RX-' if inv else 'RX+'),(rm,'RX+' if inv else 'RX-')): b.l('U1.%d'%pn,'DN%d_%s'%(i,n))
b.l('U1.42','DN6_D+');b.l('U1.41','DN6_D-')
b.w('U1.81',(24,8),(24,10),'U1.82');b.w((24,10),(36,10));b.v((36,10),'+3V3')
b.r('R36','100k',30,18,rot=90,text='above') if 0 else None
b.l('U1.86','RX5_PD');b.l('U1.87','RX5_PD')
for i,pn in enumerate((60,59,58,57)): b.l('U1.%d'%pn,'DN%d_PRT_CTL'%(i+1))
b.l('U1.77','PRT_CTL6')
b.v('U1.26','+3V3');b.v('U1.9','+1V15');b.v('U1.101','GND')
RAF='Resistor_SMD:R_Array_Convex_4x0402'
RN={'RN1':(44,45,46,47,6),'RN2':(48,61,66,68,18),'RN3':(71,72,73,74,30),'RN4':(75,76,3,None,42)}
for r,(p4,p3,p2,p1,y0) in RN.items():
    b.p(r,'Device:R_Pack04','100k',-36,y0+2,RAF,'EXB-28V104JX','Panasonic','C2654087',rot=90,text='above')
    for q,pn in zip((4,3,2,1),(p4,p3,p2,p1)):
        if pn: b.w('U1.%d'%pn,'%s.%d'%(r,q))
    b.w(r+'.5',(-42,y0),(-42,y0+6),r+'.8');b.w(r+'.6',(-42,y0+2));b.w(r+'.7',(-42,y0+4))
    if y0>6: b.w((-42,y0-6),(-42,y0))
b.nc('RN4.1');b.v((-42,48),'GND')
# crystal
b.p('Y1','Device:Crystal_GND24_Small','25MHz',-84,-46,'Crystal:Crystal_SMD_3225-4Pin_3.2x2.5mm','ABM8-25.000MHZ-B2-T','Abracon','C596899',text='above')
b.c('C46','27pF',-92,-42,text='left');b.c('C47','27pF',-76,-42)
b.w('Y1.1',(-92,-46),'C46.1');b.w('Y1.3',(-76,-46),'C47.1');b.w('C46.2',(-84,-40));b.w((-84,-40),'C47.2');b.w('Y1.2',(-84,-40));b.v((-84,-40),'GND')
b.l((-92,-46),'XTAL_IN','left');b.l((-76,-46),'XTAL_OUT','right')
# vbus detect
b.r('R37','47k',-92,-26,text='left');b.r('R38','75k',-92,-20,text='left');b.w('R37.2','R38.1');b.v('R37.1','VBUS_UP');b.v('R38.2','GND')
b.p('D8','Diode:BAT54S','BAT54S',-76,-28,'Package_TO_SOT_SMD:SOT-23','BAT54S,215','Nexperia','C47546',text='above')
b.w((-92,-22),(-76,-22),'D8.3');b.w((-76,-22),(-70,-22));b.l((-70,-22),'HUB_VBUS_DET','right');b.v('D8.1','GND');b.v('D8.2','+3V3')
# strap rows
rows=[('R39','200k','CFG_NON_REM'),('R40','200k','CFG_BC_EN'),('R41','10k','CFG_STRAP1'),('R42','200k','CFG_STRAP2'),('R43','200k','CFG_STRAP3'),('R44','12k','RBIAS'),('R36','100k','RX5_PD')]
for i,(r,v,n) in enumerate(rows):
    y=-8+6*i; b.r(r,v,-92,y,rot=90); b.l((-90,y),n,'right')
    if i: b.w((-94,y-6),(-94,y))
b.w((-94,28),(-98,28));b.v((-98,28),'GND')
rows=[('R45','10k','TEST1'),('R46','10k','TEST2'),('R47','10k','TEST3'),('R48','10k','PRT_CTL6')]
for i,(r,v,n) in enumerate(rows):
    y=38+6*i; b.r(r,v,-92,y,rot=90); b.l((-90,y),n,'right')
    if i: b.w((-94,y-6),(-94,y))
b.w((-94,38),(-100,38));b.v((-100,38),'+3V3')
# ================= hub decoupling
b=B('HUB DECOUPLING (ONE 100 nF PER SUPPLY PIN)','green');blocks.append(b)
b.bank([('C%d'%n,'100nF') for n in range(48,56)]+[('C56','1nF'),('C57','4.7uF')],0,0,'+3V3')
b.bank([('C%d'%n,'100nF') for n in range(58,67)]+[('C67','1nF'),('C68','4.7uF'),('C69','4.7uF')],0,18,'+1V15')
# ================= mux + connector ports
FC='Connector_USB:USB_C_Receptacle_Amphenol_12401610E4-2A'
def typec(title,color,J,U,ds,ccaps,pre,hub,kind,sel):
    """mux on the left, ESD arrays in the middle, connector mirrored on the right"""
    b=B(title,color);blocks.append(b)
    b.p(U,'hub:HD3SS3212','HD3SS3212',0,0,'Package_DFN_QFN:DHVQFN-20-1EP_2.5x4.5mm_P0.5mm_EP1x3mm','HD3SS3212IRKSR','Texas Instruments','C544517')
    # pin -> signal, chosen so that the 10 Gb/s pairs route without crossing (P/N of a passive mux are interchangeable)
    if kind=='dn': m={8:'TX+',7:'TX-',4:'RX-',3:'RX+',12:'TX1+',13:'TX1-',14:'RX1-',15:'RX1+',16:'TX2+',17:'TX2-',18:'RX2-',19:'RX2+'}
    else: m={8:'TX+',7:'TX-',3:'RX+',4:'RX-',12:'TX1+',13:'TX1-',15:'RX1+',14:'RX1-',16:'TX2+',17:'TX2-',19:'RX2+',18:'RX2-'}
    for pn in (12,13,14,15,16,17,18,19): b.l('%s.%d'%(U,pn),pre+'_'+m[pn])
    for pn in (3,4): b.l('%s.%d'%(U,pn),hub+'_'+m[pn],stub=2)
    ca,cb=ccaps[:2]   # on TX- (pin 7, y-2) and TX+ (pin 8, y0)
    b.c(ca,'220nF',-34,-2,rot=90,text='above');b.c(cb,'220nF',-26,0,rot=90,text='below');b.l((-20,-2),pre+'M_'+m[7],'right');b.l((-20,0),pre+'M_'+m[8],'right')
    b.w(ca+'.2',(-20,-2));b.w((-18,-2),U+'.7');b.w(cb+'.2',(-20,0));b.w((-18,0),U+'.8');b.l(ca+'.1',hub+'_'+m[7],stub=4);b.l(cb+'.1',hub+'_'+m[8],stub=12)
    b.l(U+'.9',sel);b.v(U+'.2','GND');b.v(U+'.6','+3V3');b.v(U+'.5','GND');b.nc(U+'.1',U+'.10')
    b.c(ccaps[2],'100nF',-34,16);b.v(ccaps[2]+'.1','+3V3');b.v(ccaps[2]+'.2','GND')
    def esd(ref,y,s4):
        b.p(ref,ESD,'TPD4E02B04',50,y,UF,'TPD4E02B04DQAR','Texas Instruments','C106794',text='right')
        for i,(p1,p2) in enumerate(((1,10),(2,9),(4,7),(5,6))):
            b.w('%s.%d'%(ref,p1),'%s.%d'%(ref,p2)); b.l('%s.%d'%(ref,p1),pre+'_'+s4[i])
        b.v(ref+'.3','GND')
    if kind=='dn': esd(ds[0],-18,('TX1+','TX1-','RX1-','RX1+'));esd(ds[1],12,('TX2+','TX2-','RX2-','RX2+'))
    else: esd(ds[0],-18,('RX1+','RX1-','TX1-','TX1+'));esd(ds[1],12,('RX2+','RX2-','TX2-','TX2+'))
    b.p(J,'Connector:USB_C_Receptacle','12401610E4#2A',96,-4,FC,'12401610E4#2A','Amphenol','C5119948',mirror='y',text='above')
    b.w(J+'.SH',(102,30),(96,30),J+'.A1');b.v((96,30),'GND');b.nc(J+'.A8',J+'.B8')
    for pn,s in (('B10','RX1+'),('B11','RX1-'),('A3','TX1-'),('A2','TX1+'),('A10','RX2-'),('A11','RX2+'),('B3','TX2+'),('B2','TX2-')): b.l(J+'.'+pn,pre+'_'+s)
    b.w(J+'.A7',J+'.B7');b.w(J+'.A6',J+'.B6')
    dd='UP' if kind=='up' else hub
    b.l(J+'.A7',dd+'_D-');b.l(J+'.A6',dd+'_D+')
    b.l(J+'.A5',pre+'_CC1'+('C' if kind=='up' else ''));b.l(J+'.B5',pre+'_CC2'+('C' if kind=='up' else ''))
    b.v(J+'.A4','VBUS_UP' if kind=='up' else 'VBUS_'+pre)
    # low speed ESD
    y=48
    b.p(ds[2],ESD2,'TPD4E05U06',50,y,UF,'TPD4E05U06DQAR','Texas Instruments','C138714',text='above')
    q=ds[2]
    b.w(q+'.10',q+'.1') if 0 else None
    b.nc(q+'.10',q+'.9',q+'.7',q+'.6');b.v(q+'.3','GND')
    b.l(q+'.1',dd+'_D+');b.l(q+'.2',dd+'_D-')
    if kind=='dn': b.l(q+'.4',pre+'_CC1');b.l(q+'.5',pre+'_CC2')
    else: b.nc(q+'.4',q+'.5')
    return b
b=typec('UPSTREAM USB-C PORT TO THE LAPTOP','teal','J1','U2',('D9','D10','D11'),('C70','C71','C72'),'UP','HUP','up','UP_MUX_SEL')
b.c('C73','100nF',84,46);b.v('C73.1','VBUS_UP');b.v('C73.2','GND')
def dnc(n,J,U,U2,ds,cc,Rs,Cs,port):
    b=typec('DOWNSTREAM USB-C PORT %d: 10 Gb/s, CURRENT LIMITED'%n,'purple',J,U,ds,cc,'C%d'%n,'DN%d'%port,'dn','C%d_POL'%n)
    x,y=-8,46;p='C%d'%n
    b.p(U2,'Interface_USB:TPS25810RVC','TPS25810',x,y,'Package_DFN_QFN:Texas_RVC0020A_WQFN-20-1EP_3x4mm_P0.5mm_EP1.6x2.6mm','TPS25810RVCR','Texas Instruments','C473913')
    b.w(U2+'.2',(x-14,y-10),(x-14,y-8),U2+'.4');b.c(Cs[0],'10uF 25V',x-26,y-8);b.w((x-14,y-10),(x-26,y-10));b.v((x-26,y-10),'+5V');b.v(Cs[0]+'.2','GND')
    b.v(U2+'.5','+5V');b.v(U2+'.12','GND')
    b.l(U2+'.7','C_CHG_HI');b.v(U2+'.8','GND')
    b.r(Rs[0],'100k',x-14,y+10,text='left');b.w(U2+'.10',(x-14,y+6),(x-14,y+8));b.w(U2+'.9',(x-10,y+12),Rs[0]+'.2')
    # enable: RC from the hub's shared enable / overcurrent line
    b.r(Rs[1],'10k',x-34,y+2,rot=90,text='above');b.c(Cs[1],'100nF',x-26,y+4);b.w(Rs[1]+'.2',(x-26,y+2));b.w((x-26,y+2),(x-23,y+2),(x-23,y-4),U2+'.6');b.v(Cs[1]+'.2','GND')
    b.l(Rs[1]+'.1','DN%d_PRT_CTL'%port);b.l(U2+'.1','DN%d_PRT_CTL'%port)
    b.l(U2+'.11',p+'_CC1');b.l(U2+'.13',p+'_CC2');b.nc(U2+'.20',U2+'.19',U2+'.17',U2+'.16');b.l(U2+'.18',p+'_POL')
    b.r(Rs[2],'10k',x+30,y+10,text='left');b.l((x+30,y+12),p+'_POL','left') if 0 else b.w((x+30,y+12),(x+28,y+12)) if 0 else None
    b.v(Rs[2]+'.1','+3V3');b.l((x+30,y+12),p+'_POL','right')
    b.v(U2+'.14','VBUS_'+p)
    b.c(Cs[2],'10uF 25V',84,46);b.c(Cs[3],'100nF',94,46);b.w(Cs[2]+'.1',Cs[3]+'.1');b.w(Cs[2]+'.2',Cs[3]+'.2');b.v(Cs[2]+'.1','VBUS_'+p);b.v(Cs[2]+'.2','GND')
dnc(1,'J3','U3','U5',('D12','D13','D14'),('C74','C75','C76'),('R49','R50','R51'),('C77','C78','C79','C80'),1)
dnc(2,'J4','U4','U6',('D15','D16','D17'),('C81','C82','C83'),('R52','R53','R54'),('C84','C85','C86','C87'),2)
def aport(n,J,U,ds,cc,Rs,Cs,port):
    b=B('DOWNSTREAM USB-A PORT %d: 10 Gb/s, 1.2 A LIMIT'%n,'magenta');blocks.append(b);p='A%d'%n;h='DN%d'%port
    b.p(U,'hub:TPS2553DBV','TPS2553',0,0,'Package_TO_SOT_SMD:SOT-23-6','TPS2553DBVR','Texas Instruments','C55266',text='above')
    b.c(Cs[0],'10uF 25V',-26,-2);b.w(U+'.1',Cs[0]+'.1');b.v(Cs[0]+'.1','+5V');b.v(Cs[0]+'.2','GND')
    b.r(Rs[0],'10k',-32,10,rot=90,text='above');b.c(Cs[1],'100nF',-24,12);b.w(Rs[0]+'.2',(-24,10));b.w((-24,10),(-16,10),(-16,0),U+'.3');b.v(Cs[1]+'.2','GND');b.l(Rs[0]+'.1',h+'_PRT_CTL')
    b.r(Rs[1],'20k',-12,8,text='right');b.w(U+'.5',(-12,4),Rs[1]+'.1');b.v(Rs[1]+'.2','GND')
    b.v(U+'.2','GND');b.l(U+'.4',h+'_PRT_CTL')
    b.w(U+'.6',(30,-4));b.c(Cs[2],'150uF',30,-2);b.c(Cs[3],'100nF',40,-2);b.w(Cs[2]+'.1',Cs[3]+'.1');b.w(Cs[2]+'.2',Cs[3]+'.2');b.v(Cs[2]+'.1','VBUS_'+p);b.v(Cs[2]+'.2','GND')
    # series capacitors on TX
    b.c(cc[0],'220nF',-14,24,rot=90,text='above');b.c(cc[1],'220nF',-6,30,rot=90,text='below')
    b.l(cc[0]+'.1',h+'_TX+');b.l(cc[1]+'.1',h+'_TX-');b.l(cc[0]+'.2',p+'_TX+');b.l(cc[1]+'.2',p+'_TX-')
    b.p(ds[0],ESD,'TPD4E02B04',30,32,UF,'TPD4E02B04DQAR','Texas Instruments','C106794',text='right')
    for i,((p1,p2),s) in enumerate(zip(((1,10),(2,9),(4,7),(5,6)),(p+'_TX+',p+'_TX-',h+'_RX+',h+'_RX-'))):
        b.w('%s.%d'%(ds[0],p1),'%s.%d'%(ds[0],p2));b.l('%s.%d'%(ds[0],p1),s)
    b.v(ds[0]+'.3','GND')
    q=ds[1];b.p(q,ESD2,'TPD4E05U06',-8,46,UF,'TPD4E05U06DQAR','Texas Instruments','C138714',text='above')
    b.nc(q+'.10',q+'.9',q+'.7',q+'.6',q+'.4',q+'.5');b.v(q+'.3','GND');b.l(q+'.1',h+'_D+');b.l(q+'.2',h+'_D-')
    b.p(J,'Connector:USB3_A','GSB4111312HR',70,18,'hub:USB3_A_Amphenol_GSB4111312HR','GSB4111312HR','Amphenol','C5429382',mirror='y',text='above')
    b.v(J+'.1','VBUS_'+p)
    for pn,s in ((2,h+'_D-'),(3,h+'_D+'),(5,h+'_RX-'),(6,h+'_RX+'),(8,p+'_TX-'),(9,p+'_TX+')): b.l('%s.%d'%(J,pn),s)
    b.w(J+'.SH',(74,34),(72,34),J+'.7');b.w((72,34),(70,34),J+'.4');b.v((72,34),'GND')
aport(1,'J5','U7',('D18','D19'),('C88','C89'),('R55','R56'),('C90','C91','C92','C93'),3)
aport(2,'J6','U8',('D20','D21'),('C94','C95'),('R57','R58'),('C96','C97','C98','C99'),4)
# mechanical
b=B('MECHANICAL','grey');blocks.append(b)
for i in range(4):
    b.p('H%d'%(i+1),'Mechanical:MountingHole_Pad','M3',i*10,0,'MountingHole:MountingHole_3.2mm_M3_Pad_Via','N/A',text='above')
    if i: b.w('H%d.1'%i,'H%d.1'%(i+1))
b.v('H1.1','GND')
for i in range(3): b.p('FID%d'%(i+1),'Mechanical:Fiducial','FID',i*10,14,'Fiducial:Fiducial_1mm_Mask2mm','N/A',text='above')
plan=dict(paper='A1',title='USB-C 10 Gb/s hub with 100 W charging pass-through',rev='A',comments=['1 upstream USB-C, 1 charger USB-C, 2 downstream USB-C, 2 downstream USB-A'],
 blocks=[x.d for x in blocks],
 netclasses=[dict(name='Power high',color='red',nets=['VBUS_CHG','VSYS','VBUS_UP','VIN_BUCK']),dict(name='Power 5V',color='orange',nets=['+5V','VBUS_C1','VBUS_C2','VBUS_A1','VBUS_A2']),dict(name='Power core',color='brown',nets=['+3V3','+1V15']),
  dict(name='USB3',color='blue',nets=['*_TX*','*_RX*']),dict(name='USB2',color='green',nets=['*_D+','*_D-']),dict(name='CC',color='purple',nets=['*_CC*'])],
 notes=['1. VSYS follows the charger contract (5 to 20 V). U11 passes it to the laptop; U12 and U14 make the hub 5 V.',
 '2. Without a charger the laptop feeds +5V through U13. This path needs no firmware.',
 '3. On purpose, P and N cross on the RX pairs at U1 and on the B-row pairs (RX1, TX2) at J1, J3 and J4: straight routes, no skew. USB 3.2 receivers must correct polarity.',
 '4. U1 runs from its internal ROM. Port 5 is disabled by D+/D- pull-ups; port 6 is the USB 2.0 link to U9.',
 '5. DNx_PRT_CTL is shared: U1 enables the port switch and senses its open-drain FAULT on the same line.',
 '6. A blank U9 starts its USB DFU loader and can be programmed through J1. SW1 held at power-up does the same later.',
 '7. TX series capacitors are 220 nF. The far end supplies the RX capacitors.'])
json.dump(plan,open('/home/amronos/project/boards/usbc-hub/plan/usbc-hub.plan.json','w'),indent=1)
print(sum(len(x.d['parts']) for x in blocks),'parts')

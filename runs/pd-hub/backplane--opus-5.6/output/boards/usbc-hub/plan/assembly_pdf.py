"""Enlarged top-side assembly drawing (vector PDF, A3) from the saved board file (read only)."""
import math, re, zlib
def sexp(t):
    st = [[]]
    for k in re.findall(r'"(?:[^"\\]|\\.)*"|\(|\)|[^\s()]+', t):
        if k == '(': st.append([])
        elif k == ')': x = st.pop(); st[-1].append(x)
        else: st[-1].append(k[1:-1] if k[0] == '"' else k)
    return st[0][0]
get = lambda n, k: next((x for x in n if isinstance(x, list) and x and x[0] == k), None)
alls = lambda n, k: [x for x in n if isinstance(x, list) and x and x[0] == k]
def make(board, out, skip=()):
    b = sexp(open(board).read()); MM = 72 / 25.4; S = 4.1 * MM; X0, Y0 = 96., 100.; W, H = 420 * MM, 297 * MM; c = []
    px = lambda x, y: ((x - X0) * S + 14 * MM, H - ((y - Y0) * S + 10 * MM))
    def line(p, q, w, col=(0, 0, 0)): c.append('%.2f %.2f %.2f RG %.2f w %.2f %.2f m %.2f %.2f l S' % (*col, w, *px(*p), *px(*q)))
    def poly(P, col): c.append('%.2f %.2f %.2f rg ' % col + ' '.join('%.2f %.2f %s' % (*px(*p), 'l' if i else 'm') for i, p in enumerate(P)) + ' f')
    def text(x, y, s, h, col=(0, 0, 0), rot=0, raw=False):
        s = s.replace('(', '\\(').replace(')', '\\)'); w = .556 * h * len(s); X, Y = (x, y) if raw else px(x, y); co, si = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        if not raw: X, Y = X - w / 2 * co + h * .35 * si, Y - w / 2 * si - h * .35 * co
        c.append('BT %.2f %.2f %.2f rg /F1 %.2f Tf %.3f %.3f %.3f %.3f %.2f %.2f Tm (%s) Tj ET' % (*col, h, co, si, -si, co, X, Y, s))
    for k in ('gr_line', 'gr_rect', 'gr_arc'):
        for g in alls(b, k):
            if get(g, 'layer')[1] != 'Edge.Cuts': continue
            s, e = [[float(v) for v in get(g, q)[1:3]] for q in ('start', 'end')]
            if k == 'gr_rect': P = [s, [e[0], s[1]], e, [s[0], e[1]], s]
            elif k == 'gr_arc': P = [s, [float(v) for v in get(g, 'mid')[1:3]], e]
            else: P = [s, e]
            for p, q in zip(P, P[1:]): line(p, q, 1.2)
    labels = []
    for f in alls(b, 'footprint'):
        ref = next(p[2] for p in alls(f, 'property') if p[1] == 'Reference'); tf = get(f, 'transform')
        at = [float(v) for v in get(tf, 'translate')[1:3]]; rot = float((get(tf, 'rotate') or [0, 0])[1]); a = math.radians(rot)
        tr = lambda x, y: (at[0] + x * math.cos(a) + y * math.sin(a), at[1] - x * math.sin(a) + y * math.cos(a))
        P1 = None; fitted = ref not in skip
        for p in alls(f, 'pad'):
            if not any(l in ('F.Cu', '*.Cu') for l in get(p, 'layers')[1:]): continue
            v = [float(q) for q in get(p, 'at')[1:]]; w, h = [float(q) / 2 for q in get(p, 'size')[1:3]]; t = math.radians((v[2] if len(v) > 2 else 0) - rot)
            C = [(v[0] + dx * math.cos(t) + dy * math.sin(t), v[1] - dx * math.sin(t) + dy * math.cos(t)) for dx, dy in ((-w, -h), (w, -h), (w, h), (-w, h))]
            poly([tr(*q) for q in C], (.80, .84, .90) if fitted else (.93, .93, .93))
            if p[1] in ('1', 'A1') and P1 is None: P1 = tr(v[0], v[1])
        xs, ys = [], []
        for k in ('fp_line', 'fp_rect', 'fp_circle', 'fp_poly'):
            for g in alls(f, k):
                if get(g, 'layer')[1] != 'F.Fab': continue
                if k == 'fp_poly': L = [[float(v) for v in q[1:3]] for q in alls(get(g, 'pts'), 'xy')]; L.append(L[0])
                else: s = [float(v) for v in (get(g, 'start') or get(g, 'center'))[1:3]]; e = [float(v) for v in get(g, 'end')[1:3]]
                if k == 'fp_poly': pass
                elif k == 'fp_line': L = [s, e]
                elif k == 'fp_rect': L = [s, [e[0], s[1]], e, [s[0], e[1]], s]
                else: r = math.dist(s, e); L = [(s[0] + r * math.cos(i * .3927), s[1] + r * math.sin(i * .3927)) for i in range(17)]
                for q in L: xs.append(q[0]); ys.append(q[1])
                for p, q in zip(L, L[1:]): line(tr(*p), tr(*q), .5, (.35, .35, .35))
        if P1 and ref[0] in 'UDQJY' or (P1 and ref in ('C29', 'C92', 'C98')): poly([(P1[0] + .16 * math.cos(i * .785), P1[1] + .16 * math.sin(i * .785)) for i in range(8)], (.85, .1, .1))
        if xs and ref[0] != 'H' and ref[:3] != 'FID':
            m = tr((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2); w, h = max(xs) - min(xs), max(ys) - min(ys)
            if round(rot / 90) % 2: w, h = h, w
            r = 90 if h > w * 1.05 else 0; w, h = max(w, h), min(w, h); sz = min(14, max(4.6, min(w * S / (.6 * len(ref)), h * S * .8)))
            labels.append((*m, ref, sz, (0, .1, .55) if fitted else (.5, .5, .5), r))
    for l in labels: text(*l)
    y = 36
    for s in ('USB-C HUB REV A - ASSEMBLY, TOP SIDE (4.1:1). All parts are on the top side.',
              'Red dot: pin 1 (diode and LED: cathode; tantalum/polymer capacitor: positive). Grey: not fitted (J7 pads, mounting holes, fiducials).',
              'J5 and J6 are through-hole. J1 to J4 have through-hole shell tabs: solder them too. Values and part numbers: usbc-hub-bom.csv.'):
        text(14 * MM, y, s, 10, raw=True); y -= 13
    d = zlib.compress('\n'.join(c).encode()); o = [b'<</Type/Catalog/Pages 2 0 R>>', b'<</Type/Pages/Kids[3 0 R]/Count 1>>',
        b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 %d %d]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>' % (W, H),
        b'<</Length %d/Filter/FlateDecode>>stream\n' % len(d) + d + b'\nendstream', b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
    r = b'%PDF-1.4\n'; pos = []
    for i, x in enumerate(o, 1): pos.append(len(r)); r += b'%d 0 obj' % i + x + b'\nendobj\n'
    q = len(r); r += b'xref\n0 6\n0000000000 65535 f \n' + b''.join(b'%010d 00000 n \n' % p for p in pos) + b'trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF' % q
    open(out, 'wb').write(r)

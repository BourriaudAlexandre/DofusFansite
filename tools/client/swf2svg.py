#!/usr/bin/env python3
"""Convertit une icône SWF du client Retro (clips/items, clips/jobs…) en SVG.

Gère : DefineShape 1-4 (couleurs, dégradés, remplissages bitmap), images JPEG/PNG
intégrées, symboles (DefineSprite, image 1), transformations de couleur et masques.
Ignore : filtres, textes, scripts.

Usage : python3 swf2svg.py entrée.swf sortie.svg
"""
import base64, io, struct, sys, zlib
from swfstage import parse

# --- Lecture de bits --------------------------------------------------------
class BR:
    def __init__(s, b, p=0): s.b = b; s.p = p * 8
    def u(s, n):
        v = 0
        for _ in range(n):
            v = (v << 1) | ((s.b[s.p >> 3] >> (7 - (s.p & 7))) & 1); s.p += 1
        return v
    def s_(s, n):
        if n == 0: return 0
        v = s.u(n); return v - (1 << n) if v >> (n - 1) else v
    def align(s): s.p = (s.p + 7) & ~7
    def byte(s): s.align(); v = s.b[s.p >> 3]; s.p += 8; return v
    def u16(s): s.align(); v = struct.unpack_from('<H', s.b, s.p >> 3)[0]; s.p += 16; return v
    def pos(s): s.align(); return s.p >> 3
    def rect(s):
        s.align(); n = s.u(5); r = [s.s_(n) for _ in range(4)]; s.align(); return r
    def matrix(s):
        s.align(); a = d = 1.0; b = c = 0.0
        if s.u(1): n = s.u(5); a = s.s_(n) / 65536; d = s.s_(n) / 65536
        if s.u(1): n = s.u(5); b = s.s_(n) / 65536; c = s.s_(n) / 65536
        n = s.u(5); tx = s.s_(n); ty = s.s_(n); s.align(); return (a, b, c, d, tx, ty)
    def cxform(s, alpha):
        s.align(); ha = s.u(1); hm = s.u(1); n = s.u(4)
        k = 4 if alpha else 3
        m = [s.s_(n) / 256 for _ in range(k)] if hm else [1.0] * k
        a = [s.s_(n) for _ in range(k)] if ha else [0] * k
        s.align()
        if not alpha: m.append(1.0); a.append(0)
        return m, a

def mul(m1, m2):
    """m1 ∘ m2 (appliquer m2 puis m1)."""
    a1, b1, c1, d1, e1, f1 = m1; a2, b2, c2, d2, e2, f2 = m2
    return (a1*a2 + c1*b2, b1*a2 + d1*b2, a1*c2 + c1*d2, b1*c2 + d1*d2,
            a1*e2 + c1*f2 + e1, b1*e2 + d1*f2 + f1)

def tbox(m, box):
    if box is None: return None
    x0, x1, y0, y1 = box; a, b, c, d, e, f = m
    pts = [(a*x + c*y + e, b*x + d*y + f) for x in (x0, x1) for y in (y0, y1)]
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return [min(xs), max(xs), min(ys), max(ys)]

def union(a, b):
    if a is None: return b
    if b is None: return a
    return [min(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), max(a[3], b[3])]

def inter(a, b):
    if a is None or b is None: return a if b is None else b
    r = [max(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), min(a[3], b[3])]
    return r if r[0] < r[1] and r[2] < r[3] else None

hexc = lambda c: '#%02x%02x%02x' % c
fm = lambda m: 'matrix(%s)' % ' '.join(('%.5g' % v) for v in m)

# --- Formes ------------------------------------------------------------------
def color(r, alpha):
    c = (r.byte(), r.byte(), r.byte()); a = r.byte() / 255 if alpha else 1
    return c, a

def fills(r, ver):
    n = r.byte()
    if n == 0xff and ver >= 2: n = r.u16()
    out = []
    for _ in range(n):
        t = r.byte()
        if t == 0: out.append(('s', color(r, ver >= 3)))
        elif t in (0x10, 0x12, 0x13):
            m = r.matrix(); h = r.byte(); st = []
            for _ in range(h & 15): st.append((r.byte(), color(r, ver >= 3)))
            if t == 0x13: r.u16()
            out.append(('l' if t == 0x10 else 'r', m, st, h >> 6))
        elif t in (0x40, 0x41, 0x42, 0x43):
            bid = r.u16(); m = r.matrix(); out.append(('b', bid, m, t in (0x40, 0x42)))
        else: raise ValueError('remplissage %x' % t)
    return out

def lines(r, ver):
    n = r.byte()
    if n == 0xff: n = r.u16()
    out = []
    for _ in range(n):
        w = r.u16()
        if ver == 4:
            r.u(2); join = r.u(2); hasfill = r.u(1); r.u(3); r.u(5); r.u(1); r.u(2)
            if join == 2: r.u16()
            if hasfill:
                f = fills_one(r)
                out.append((w, f[1] if f[0] == 's' else ((128, 128, 128), 1)))
            else: out.append((w, color(r, True)))
        else: out.append((w, color(r, ver >= 3)))
    return out

def fills_one(r):
    """Un seul FILLSTYLE (pour les traits remplis de DefineShape4)."""
    t = r.byte()
    if t == 0: return ('s', color(r, True))
    if t in (0x10, 0x12, 0x13):
        r.matrix(); h = r.byte(); st = [(r.byte(), color(r, True)) for _ in range(h & 15)]
        if t == 0x13: r.u16()
        return ('s', st[0][1]) if st else ('s', ((128, 128, 128), 1))
    r.u16(); r.matrix(); return ('s', ((128, 128, 128), 1))

def parse_shape(b, ver):
    r = BR(b); cid = r.u16(); bounds = r.rect()
    if ver == 4: r.rect(); r.byte()
    fs = fills(r, ver); ls = lines(r, ver)
    r.align(); nf = r.u(4); nl = r.u(4)
    x = y = 0; f0 = f1 = ln = 0; groups = []; cur = []
    while True:
        if r.u(1) == 0:
            fl = r.u(5)
            if fl == 0: break
            if fl & 1: n = r.u(5); x = r.s_(n); y = r.s_(n)
            if fl & 2: f0 = r.u(nf)
            if fl & 4: f1 = r.u(nf)
            if fl & 8: ln = r.u(nl)
            if fl & 16:
                groups.append((fs, ls, cur)); cur = []
                fs = fills(r, ver); ls = lines(r, ver); r.align(); nf = r.u(4); nl = r.u(4)
                f0 = f1 = ln = 0
        else:
            if r.u(1):
                n = r.u(4) + 2
                if r.u(1): dx = r.s_(n); dy = r.s_(n)
                elif r.u(1): dx = 0; dy = r.s_(n)
                else: dx = r.s_(n); dy = 0
                cur.append((f0, f1, ln, x, y, None, x + dx, y + dy)); x += dx; y += dy
            else:
                n = r.u(4) + 2
                cx = x + r.s_(n); cy = y + r.s_(n); ax = cx + r.s_(n); ay = cy + r.s_(n)
                cur.append((f0, f1, ln, x, y, (cx, cy), ax, ay)); x, y = ax, ay
    groups.append((fs, ls, cur))
    return cid, [bounds[0], bounds[1], bounds[2], bounds[3]], groups

def chain(segs):
    from collections import defaultdict
    starts = defaultdict(list)
    for i, s in enumerate(segs): starts[(s[0], s[1])].append(i)
    used = [False] * len(segs); out = []
    for i in range(len(segs)):
        if used[i]: continue
        used[i] = True; s = segs[i]; d = ['M%d %d' % (s[0], s[1])]; first = (s[0], s[1])
        while True:
            d.append(('Q%d %d %d %d' % (s[2][0], s[2][1], s[3], s[4])) if s[2] else ('L%d %d' % (s[3], s[4])))
            end = (s[3], s[4])
            if end == first: d.append('Z'); break
            nxt = [j for j in starts[end] if not used[j]]
            if not nxt: break
            j = nxt[0]; used[j] = True; s = segs[j]
        out.append(''.join(d))
    return out

# --- Document ----------------------------------------------------------------
class Doc:
    def __init__(s, data):
        s.ver, _, s.tags = parse(data)
        s.chars = {}; s.defs = []; s.uid = 0; s.jpegtables = b''; s.bitmaps = {}
        s.main = []  # contrôle du scénario principal
        for code, b in s.tags:
            s.define(code, b, s.main)

    def nid(s, p='i'):
        s.uid += 1; return '%s%d' % (p, s.uid)

    def define(s, code, b, ctl):
        if code in (2, 22, 32, 83):
            ver = {2: 1, 22: 2, 32: 3, 83: 4}[code]
            try:
                cid, bounds, groups = parse_shape(b, ver)
                s.chars[cid] = ('shape', bounds, groups)
            except Exception:
                pass
        elif code == 39:
            cid, _ = struct.unpack_from('<HH', b, 0)
            s.chars[cid] = ('sprite', sprite_tags(b[4:]))
        elif code == 8: s.jpegtables = b
        elif code in (6, 21, 35, 20, 36):
            try: s.chars[struct.unpack_from('<H', b, 0)[0]] = ('bitmap', code, b[2:])
            except Exception: pass
        elif code in (4, 26, 70, 5, 28, 1):
            ctl.append((code, b))

    # Bitmaps -> data URI PNG/JPEG
    def bitmap(s, bid):
        if bid in s.bitmaps: return s.bitmaps[bid]
        ch = s.chars.get(bid); res = None
        try:
            from PIL import Image
            if ch and ch[0] == 'bitmap':
                _, code, d = ch
                if code in (6, 21, 35):
                    if code == 35:
                        off = struct.unpack_from('<I', d, 0)[0]; jpg = d[4:4 + off]; alpha = d[4 + off:]
                    else: jpg = d; alpha = None
                    if code == 6: jpg = s.jpegtables[:-2] + jpg[2:] if s.jpegtables else jpg
                    jpg = jpg.replace(b'\xff\xd9\xff\xd8', b'')
                    if jpg[:4] == b'\xff\xd8\xff\xd8': jpg = jpg[2:]
                    im = Image.open(io.BytesIO(jpg)).convert('RGBA')
                    if alpha:
                        a = zlib.decompress(alpha)
                        if len(a) == im.width * im.height:
                            im.putalpha(Image.frombytes('L', im.size, a))
                else:
                    fmt, w, h = d[0], *struct.unpack_from('<HH', d, 1)
                    if fmt == 3:
                        nc = d[5] + 1; raw = zlib.decompress(d[6:])
                        cs = 4 if code == 36 else 3
                        pal = raw[:nc * cs]; stride = (w + 3) & ~3; px = raw[nc * cs:]
                        im = Image.new('RGBA', (w, h)); out = bytearray()
                        for yy in range(h):
                            for xx in range(w):
                                i = px[yy * stride + xx] * cs
                                out += pal[i:i + cs] + (b'' if cs == 4 else b'\xff')
                        im = Image.frombytes('RGBA', (w, h), bytes(out))
                    elif fmt == 5:
                        raw = zlib.decompress(d[5:])
                        im = Image.frombytes('RGBA', (w, h), raw, 'raw', 'ARGB')
                        if code == 36:  # alpha prémultiplié
                            import numpy as np
                            a = np.asarray(im).astype(float); al = a[..., 3:4] / 255
                            a[..., :3] = np.where(al > 0, a[..., :3] / np.maximum(al, 1e-6), 0)
                            im = Image.fromarray(np.clip(a, 0, 255).astype('uint8'))
                        else: im.putalpha(255)
                    else: im = None
                if im:
                    bio = io.BytesIO(); im.save(bio, 'PNG')
                    res = ('data:image/png;base64,' + base64.b64encode(bio.getvalue()).decode(), im.width, im.height)
        except Exception:
            res = None
        s.bitmaps[bid] = res
        return res

    def shape_svg(s, groups):
        parts = []
        for (fs, ls, edges) in groups:
            byfill = {}
            for (f0, f1, ln, x0, y0, c, x1, y1) in edges:
                if f1: byfill.setdefault(f1, []).append((x0, y0, c, x1, y1))
                if f0: byfill.setdefault(f0, []).append((x1, y1, c, x0, y0))
            for fi in sorted(byfill):
                if fi > len(fs): continue
                f = fs[fi - 1]; d = ' '.join(chain(byfill[fi]))
                if f[0] == 's':
                    c, a = f[1]
                    parts.append('<path d="%s" fill="%s"%s/>' % (d, hexc(c), ' fill-opacity="%.3f"' % a if a < 1 else ''))
                elif f[0] in 'lr':
                    gid = s.nid('g')
                    stops = ''.join('<stop offset="%.3f" stop-color="%s"%s/>' % (p / 255, hexc(col), ' stop-opacity="%.3f"' % al if al < 1 else '') for p, (col, al) in f[2])
                    spread = {1: ' spreadMethod="reflect"', 2: ' spreadMethod="repeat"'}.get(f[3], '')
                    if f[0] == 'l':
                        s.defs.append('<linearGradient id="%s" gradientUnits="userSpaceOnUse" x1="-16384" y1="0" x2="16384" y2="0" gradientTransform="%s"%s>%s</linearGradient>' % (gid, fm(f[1]), spread, stops))
                    else:
                        s.defs.append('<radialGradient id="%s" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="16384" gradientTransform="%s"%s>%s</radialGradient>' % (gid, fm(f[1]), spread, stops))
                    parts.append('<path d="%s" fill="url(#%s)"/>' % (d, gid))
                elif f[0] == 'b':
                    bm = s.bitmap(f[1])
                    if not bm: continue
                    pid = s.nid('p'); uri, w, h = bm
                    s.defs.append('<pattern id="%s" patternUnits="userSpaceOnUse" width="%d" height="%d" patternTransform="%s"><image href="%s" width="%d" height="%d"%s/></pattern>' % (pid, w, h, fm(f[2]), uri, w, h, '' if f[3] else ' style="image-rendering:pixelated"'))
                    parts.append('<path d="%s" fill="url(#%s)"/>' % (d, pid))
            bylines = {}
            for (f0, f1, ln, x0, y0, c, x1, y1) in edges:
                if ln: bylines.setdefault(ln, []).append((x0, y0, c, x1, y1))
            for li, segs in bylines.items():
                if li > len(ls): continue
                w, (c, a) = ls[li - 1]
                parts.append('<path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linecap="round" stroke-linejoin="round"%s/>' % (' '.join(chain(segs)), hexc(c), max(w, 20), ' stroke-opacity="%.3f"' % a if a < 1 else ''))
        return ''.join(parts)

    def cx_filter(s, cx):
        (mr, mg, mb, ma), (ar, ag, ab, aa) = cx
        if (mr, mg, mb, ma, ar, ag, ab, aa) == (1, 1, 1, 1, 0, 0, 0, 0): return ''
        fid = s.nid('f')
        s.defs.append('<filter id="%s" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="%.4g 0 0 0 %.4g 0 %.4g 0 0 %.4g 0 0 %.4g 0 %.4g 0 0 0 %.4g %.4g"/></filter>' % (fid, mr, ar / 255, mg, ag / 255, mb, ab / 255, ma, aa / 255))
        return ' filter="url(#%s)"' % fid

    def frame1(s, ctl):
        """Liste d'affichage après la première image : {depth: dict}"""
        dl = {}
        for code, b in ctl:
            if code == 1: break
            if code == 4:
                cid, depth = struct.unpack_from('<HH', b, 0); r = BR(b, 4)
                dl[depth] = {'id': cid, 'm': r.matrix(), 'cx': None, 'clip': 0}
            elif code in (26, 70):
                r = BR(b); fl = r.byte(); fl2 = r.byte() if code == 70 else 0
                depth = r.u16()
                if code == 70 and fl2 & 8:  # nom de classe
                    while r.byte() != 0: pass
                e = dict(dl.get(depth, {'id': None, 'm': (1, 0, 0, 1, 0, 0), 'cx': None, 'clip': 0}))
                if fl & 2: e['id'] = r.u16()
                if fl & 4: e['m'] = r.matrix()
                if fl & 8: e['cx'] = r.cxform(True)
                if fl & 16: r.u16()
                if fl & 32:
                    while r.byte() != 0: pass
                if fl & 64: e['clip'] = r.u16()
                if (fl & 1) and not (fl & 2) and depth not in dl: continue
                dl[depth] = e
            elif code in (5, 28):
                depth = struct.unpack_from('<H', b, 2 if code == 5 else 0)[0]; dl.pop(depth, None)
        return dl

    def render(s, cid, depth_guard=0):
        """-> (svg, bbox)"""
        ch = s.chars.get(cid)
        if not ch or depth_guard > 12: return '', None
        if ch[0] == 'shape': return s.shape_svg(ch[2]), ch[1]
        if ch[0] == 'sprite': return s.render_list(ch[1], depth_guard + 1)
        return '', None

    def render_list(s, ctl, g=0):
        dl = s.frame1(ctl); out = []; box = None
        items = sorted(dl.items()); i = 0
        while i < len(items):
            depth, e = items[i]
            if e['clip']:
                msvg, mbox = s.render(e['id'], g)
                mbox = tbox(e['m'], mbox)
                inner = []; ibox = None; j = i + 1
                while j < len(items) and items[j][0] <= e['clip']:
                    sv, bx = s.place(items[j][1], g); inner.append(sv); ibox = union(ibox, bx); j += 1
                mid = s.nid('m')
                s.defs.append('<mask id="%s" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000"><g transform="%s" filter="url(#white)">%s</g></mask>' % (mid, fm(e['m']), msvg))
                out.append('<g mask="url(#%s)">%s</g>' % (mid, ''.join(inner)))
                box = union(box, inter(mbox, ibox)); i = j; continue
            sv, bx = s.place(e, g); out.append(sv); box = union(box, bx); i += 1
        return ''.join(out), box

    def place(s, e, g):
        if e['id'] is None: return '', None
        sv, bx = s.render(e['id'], g)
        if not sv: return '', None
        flt = s.cx_filter(e['cx']) if e['cx'] else ''
        if e['cx'] and e['cx'][0][3] == 0 and e['cx'][1][3] <= 0: return '', None  # invisible
        return '<g transform="%s"%s>%s</g>' % (fm(e['m']), flt, sv), tbox(e['m'], bx)

    def svg(s, pad=0.04):
        body, box = s.render_list(s.main)
        if not box or not body: return None
        x0, x1, y0, y1 = box; w = x1 - x0; h = y1 - y0
        side = max(w, h) * (1 + 2 * pad); cx = (x0 + x1) / 2; cy = (y0 + y1) / 2
        vb = '%.0f %.0f %.0f %.0f' % (cx - side / 2, cy - side / 2, side, side)
        defs = '<filter id="white"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter>' + ''.join(s.defs)
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s"><defs>%s</defs>%s</svg>' % (vb, defs, body)

def sprite_tags(d):
    tags = []; p = 0
    while p < len(d):
        h = struct.unpack_from('<H', d, p)[0]; p += 2; code = h >> 6; ln = h & 63
        if ln == 63: ln = struct.unpack_from('<I', d, p)[0]; p += 4
        tags.append((code, d[p:p + ln])); p += ln
        if code == 0: break
    return tags

def convert(data):
    return Doc(data).svg()

if __name__ == '__main__':
    out = convert(open(sys.argv[1], 'rb').read())
    if out is None: sys.exit('rien à dessiner')
    open(sys.argv[2], 'w').write(out)

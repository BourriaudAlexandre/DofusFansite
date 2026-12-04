import sys, struct, zlib, io, os
sys.path.insert(0, os.path.dirname(__file__))
from swfstage import parse, exports
from PIL import Image

def read_matrix(b, p):
    """Lit une MATRIX SWF à l'octet p, renvoie (sx, sy, tx, ty) en twips."""
    bits = ''.join(f'{x:08b}' for x in b[p:p+40]); i = 0
    def u(n):
        nonlocal i; v = int(bits[i:i+n], 2) if n else 0; i += n; return v
    def s(n):
        v = u(n); return v - (1 << n) if n and v >> (n - 1) else v
    sx = sy = 1.0
    if u(1):
        n = u(5); sx = s(n) / 65536; sy = s(n) / 65536
    if u(1):
        n = u(5); s(n); s(n)
    n = u(5); tx = s(n); ty = s(n)
    return sx, sy, tx, ty

def load(path):
    ver, rc, tags = parse(open(path, 'rb').read())
    tables = b''
    bitmaps, shapes, sprites = {}, {}, {}
    for code, b in tags:
        if code == 8: tables = b
        elif code in (6, 21, 35):
            cid = struct.unpack_from('<H', b)[0]
            if code == 6: data = tables[:-2] + b[2:].lstrip(b'\xff\xd8')[0:]  # rare
            elif code == 21: data = b[2:]
            else:
                off = struct.unpack_from('<I', b, 2)[0]; data = b[6:6+off]
            data = data.replace(b'\xff\xd9\xff\xd8', b'')
            im = Image.open(io.BytesIO(data)); im.load()
            if code == 35:
                a = zlib.decompress(b[6+off:])
                im = im.convert('RGB'); im.putalpha(Image.frombytes('L', im.size, a))
            bitmaps[cid] = im
        elif code in (2, 22, 32):
            cid = struct.unpack_from('<H', b)[0]
            # cherche une référence de bitmap dans le style de remplissage
            nb = b[2] >> 3; rect = (5 + 4 * nb + 7) // 8; p = 2 + rect
            cnt = b[p]; p += 1
            ft = b[p]
            if 0x40 <= ft <= 0x43:
                bid = struct.unpack_from('<H', b, p+1)[0]
                m = read_matrix(b, p+3)
                bits = b[2:2+rect]; bs=''.join(f'{x:08b}' for x in bits); n=int(bs[:5],2)
                vals=[int(bs[5+k*n:5+(k+1)*n],2) for k in range(4)]
                vals=[v-(1<<n) if v>>(n-1) else v for v in vals]
                shapes[cid] = (bid, m, vals)
        elif code == 39:
            cid = struct.unpack_from('<H', b)[0]
            # premiers PlaceObject2 internes
            p = 4; places = []
            while p < len(b):
                h = struct.unpack_from('<H', b, p)[0]; p += 2; c = h >> 6; ln = h & 63
                if ln == 63: ln = struct.unpack_from('<I', b, p)[0]; p += 4
                body = b[p:p+ln]; p += ln
                if c == 26:
                    fl = body[0]; q = 3; ch = None; mat = (1, 1, 0, 0)
                    if fl & 2: ch = struct.unpack_from('<H', body, q)[0]; q += 2
                    if fl & 4: mat = read_matrix(body, q)
                    places.append((ch, mat))
                if c == 0: break
            sprites[cid] = places
    return exports(tags), bitmaps, shapes, sprites

if __name__ == '__main__':
    ex, bm, sh, sp = load(sys.argv[1])
    print(len(bm), len(sh), len(sp))
    for name in ['0_0', '1_0', '0_1', '-5_-8']:
        cid = ex[name]; print(name, cid, sp.get(cid))
        for ch, mat in sp.get(cid, []):
            if ch in sh: print('   shape', sh[ch][0], sh[ch][1], sh[ch][2], bm[sh[ch][0]].size)

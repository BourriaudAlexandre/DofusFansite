"""Rend jouable un SWF de sprite Retro : place un symbole exporté sur la scène."""
import zlib, struct
class BW:
    def __init__(s): s.bits=[]
    def u(s,v,n): s.bits+= [(v>>(n-1-i))&1 for i in range(n)]
    def sgn(s,v,n): s.u(v & ((1<<n)-1), n)
    def bytes(s):
        b=s.bits+[0]*((-len(s.bits))%8)
        return bytes(int(''.join(map(str,b[i:i+8])),2) for i in range(0,len(b),8))
def tag(code,body):
    if len(body)<63 and code not in (26,): return struct.pack('<H',(code<<6)|len(body))+body
    return struct.pack('<HI',(code<<6)|63,len(body))+body
def parse(d):
    if d[:3]==b'CWS': d=d[:8]+zlib.decompress(d[8:])
    ver=d[3]; nbits=d[8]>>3; rect=(5+4*nbits+7)//8; p=8+rect
    rate_count=d[p:p+4]; p+=4; tags=[]
    while p<len(d):
        h=struct.unpack_from('<H',d,p)[0]; p+=2; code=h>>6; ln=h&63
        if ln==63: ln=struct.unpack_from('<I',d,p)[0]; p+=4
        tags.append((code,d[p:p+ln])); p+=ln
        if code==0: break
    return ver,rate_count,tags
def exports(tags):
    out={}
    for code,b in tags:
        if code==56:
            n=struct.unpack_from('<H',b,0)[0]; p=2
            for _ in range(n):
                cid=struct.unpack_from('<H',b,p)[0]; p+=2; e=b.index(b'\0',p); out[b[p:e].decode('latin1')]=cid; p=e+1
    return out
def staged(d, symbol_prefs, W=400, H=400, ox=200, oy=300, scale=1.0, bg=b'\xff\xff\xff'):
    ver,rc,tags=parse(d)
    ex=exports(tags)
    cid=None
    for s in symbol_prefs:
        if s in ex: cid=ex[s]; break
    if cid is None: return None, None
    r=BW(); r.u(16,5); r.sgn(0,16); r.sgn(W*20,16); r.sgn(0,16); r.sgn(H*20,16)
    m=BW()
    if scale!=1.0:
        sc=int(scale*65536); m.u(1,1); m.u(20,5); m.sgn(sc,20); m.sgn(sc,20)
    else: m.u(0,1)
    m.u(0,1); m.u(20,5); m.sgn(ox*20,20); m.sgn(oy*20,20)
    po=bytes([0x06])+struct.pack('<HH',1,cid)+m.bytes()
    out=[]; placed=False
    for code,b in tags:
        if code==1 and not placed:
            out.append(tag(26,po)); placed=True
        if code==9: b=bg
        out.append(tag(code,b))
    body=r.bytes()+rc+b''.join(out)
    return b'FWS'+bytes([ver])+struct.pack('<I',8+len(body))+body, [k for k,v in ex.items() if v==cid][0]

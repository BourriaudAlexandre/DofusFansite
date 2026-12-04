import struct
class T:
    def __init__(s,b,pos): s.b=b; s.pos=pos; vt=pos-struct.unpack_from('<i',b,pos)[0]; s.vt=vt; s.vlen=struct.unpack_from('<H',b,vt)[0]
    def off(s,i):
        o=4+2*i
        if o>=s.vlen: return 0
        return struct.unpack_from('<H',s.b,s.vt+o)[0]
    def _ref(s,i):
        o=s.off(i)
        if not o: return None
        p=s.pos+o; return p+struct.unpack_from('<I',s.b,p)[0]
    def str(s,i):
        p=s._ref(i)
        if p is None: return None
        n=struct.unpack_from('<I',s.b,p)[0]; return s.b[p+4:p+4+n].decode()
    def bytes(s,i):
        p=s._ref(i)
        if p is None: return b''
        n=struct.unpack_from('<I',s.b,p)[0]; return s.b[p+4:p+4+n]
    def long(s,i):
        o=s.off(i); return struct.unpack_from('<q',s.b,s.pos+o)[0] if o else 0
    def tables(s,i):
        p=s._ref(i)
        if p is None: return []
        n=struct.unpack_from('<I',s.b,p)[0]; out=[]
        for k in range(n):
            e=p+4+4*k; out.append(T(s.b,e+struct.unpack_from('<I',s.b,e)[0]))
        return out
def parse(b):
    root=T(b,struct.unpack_from('<I',b,0)[0])
    files={}; chunkloc={}
    for fr in root.tables(0):
        for bu in fr.tables(2):
            bh=bu.bytes(0).hex()
            for ch in bu.tables(1):
                chunkloc[ch.bytes(0).hex()]=(bh,ch.long(2),ch.long(1))
        for f in fr.tables(1):
            files[f.str(0)]=(f.bytes(2).hex(), f.long(1), [(c.bytes(0).hex(),c.long(1),c.long(2)) for c in f.tables(3)])
    return files,chunkloc
if __name__=='__main__':
    import sys
    files,cl=parse(open(sys.argv[1],'rb').read())
    print(len(files),len(cl))
    for k in list(files)[:3]: print(k,files[k][:2],files[k][2][:2])
    k=[k for k in files if k.endswith('clips/maps/0.swf')][0]; h=files[k]; print(k,h[:2],h[2][:3], cl.get(h[0]))

import urllib.request
BASE="https://cytrus.cdn.ankama.com/retro/bundles/"
def rng(bh,off,size):
    req=urllib.request.Request(BASE+bh[:2]+"/"+bh, headers={"Range":f"bytes={off}-{off+size-1}"})
    return urllib.request.urlopen(req,timeout=60).read()
def fetch(files,cl,name):
    h,size,chunks=files[name]
    if not chunks: chunks=[(h,size,0)]
    out=bytearray(size)
    for ch,sz,off in chunks:
        bh,boff,bsz=cl[ch]; out[off:off+sz]=rng(bh,boff,bsz)
    return bytes(out)

# Recover per-map XOR keys of Dofus Retro map files using the known cell alphabet
# and a statistical model of cell data learned iteratively (EM-like).
import json, sys, math, collections
HASH="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"
HI={c:i for i,c in enumerate(HASH)}
ALLOWED=set(map(ord,HASH))
KEYR=range(32,127)

def valid_L(c, Lmin=20, Lmax=400):
    r=_valid_L(c,Lmin,Lmax,KEYR)
    return r if r[0] else _valid_L(c,Lmin,Lmax,range(256))
def _valid_L(c, Lmin, Lmax, KEYR):
    for L in range(Lmin,Lmax+1):
        cands=[]
        for i in range(L):
            col=c[i::L]
            ks=[k for k in KEYR if all((b^k) in ALLOWED for b in col)]
            if not ks: break
            cands.append(ks)
        else:
            return L,cands
    return None,None

FAV={0:'H',1:'h',2:'a',3:'a',4:'e',5:'a',6:'a',7:'a',8:'a',9:'a'}
def init_score(ch,p): return 1.0 if ch==FAV[p%10] else 0.0

class Model:
    def __init__(s):
        s.uni=collections.defaultdict(collections.Counter)   # pos -> char
        s.big=collections.defaultdict(collections.Counter)   # (pos,prevchar) -> char
        s.ver=collections.defaultdict(collections.Counter)   # (pos,char prev cell) -> char
    def add(s,plain):
        for p,ch in enumerate(plain):
            j=p%10
            s.uni[j][ch]+=1
            if p>0: s.big[(j,plain[p-1])][ch]+=1
            if p>=10: s.ver[(j,plain[p-10])][ch]+=1
    def finalize(s):
        def norm(d):
            r={}
            for key,cnt in d.items():
                tot=sum(cnt.values())+64*0.5
                r[key]=({c:math.log((n+0.5)/tot) for c,n in cnt.items()}, math.log(0.5/tot))
            return r
        s.U=norm(s.uni); s.B=norm(s.big); s.V=norm(s.ver)
    @staticmethod
    def lp(tab,key,ch):
        t=tab.get(key)
        if t is None: return math.log(1/64)
        return t[0].get(ch,t[1])

def decode(c,key):
    L=len(key); return ''.join(chr(b^key[i%L]) for i,b in enumerate(c))

def solve(c,L,cands,model=None,iters=4):
    n=len(c)
    # initial: favourites
    key=[]
    for i in range(L):
        best=max(cands[i], key=lambda k: sum(init_score(chr(c[p]^k),p) for p in range(i,n,L)) if model is None else
                 sum(Model.lp(model.U,p%10,chr(c[p]^k)) for p in range(i,n,L)))
        key.append(best)
    if model is None: return key
    for _ in range(iters):
        changed=0
        plain=list(decode(c,key))
        for i in range(L):
            def sc(k):
                s=0.0
                for p in range(i,n,L):
                    ch=chr(c[p]^k); j=p%10
                    if p>0: s+=Model.lp(model.B,(j,plain[p-1]),ch)
                    if p+1<n: s+=Model.lp(model.B,((p+1)%10,ch),plain[p+1])
                    if p>=10: s+=Model.lp(model.V,(j,plain[p-10]),ch)
                    if p+10<n: s+=Model.lp(model.V,((p+10)%10,ch),plain[p+10])
                    if j in (0,7,8,9):
                        st=p-j
                        if st+10<=n:
                            cs=plain[st:st+10]; cs[j]=ch
                            v=[HI.get(x,0) for x in cs]
                            if v[7]&2:
                                o2=((v[0]&2)<<12)+((v[7]&1)<<12)+(v[8]<<6)+v[9]
                                s+= 4.0 if o2 in GFX else -12.0
                return s
            b=max(cands[i],key=sc)
            if b!=key[i]:
                changed+=1; key[i]=b
                for p in range(i,n,L): plain[p]=chr(c[p]^b)
        if not changed: break
    return key

GFX=set()  # gfx des objets interactifs connus (rempli dans main, hérité par les workers)
from multiprocessing import Pool
def _pre(a):
    mid,md=a; c=bytes.fromhex(md); L,cands=valid_L(c); return mid,c,L,cands
def _solve(a):
    mid,c,L,cd,model=a; return mid,solve(c,L,cd,model)
if __name__=='__main__':
    # Usage : crack3.py raw/maps_meta.json raw/maps_plain.json [raw/lang]
    from avm1 import load
    import os
    lang=sys.argv[3] if len(sys.argv)>3 else os.path.join(os.path.dirname(sys.argv[1]),'lang')
    GFX.update(int(float(k)) for k in load(os.path.join(lang,'interactiveobjects.swf'))['IO']['g'])
    maps=json.load(open(sys.argv[1]))
    pre={}
    pool=Pool(4)
    for mid,c,L,cands in pool.map(_pre,[(k,m['mapData']) for k,m in maps.items()],chunksize=20):
        if L: pre[mid]=(c,L,cands)
        else: print('noL',mid,file=sys.stderr)
    print('L found',len(pre),'/',len(maps),file=sys.stderr)
    keys=dict(pool.map(_solve,[(mid,c,L,cd,None) for mid,(c,L,cd) in pre.items()],chunksize=10))
    for it in range(3):
        model=Model()
        for mid,(c,L,cd) in pre.items(): model.add(decode(c,keys[mid]))
        model.finalize()
        nk=dict(pool.map(_solve,[(mid,c,L,cd,model) for mid,(c,L,cd) in pre.items()],chunksize=10))
        diff=sum(1 for mid in nk if nk[mid]!=keys[mid]); keys=nk
        print('iter',it,'maps changed',diff,file=sys.stderr)
    out={mid:decode(c,keys[mid]) for mid,(c,L,cd) in pre.items()}
    json.dump(out,open(sys.argv[2],'w'))

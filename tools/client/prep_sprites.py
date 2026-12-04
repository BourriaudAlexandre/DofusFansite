import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from cytrus import parse, fetch
from swfstage import staged
from concurrent.futures import ThreadPoolExecutor
files,cl=parse(open('raw/cytrus.manifest','rb').read())
m=json.load(open('raw/monsters.json'))['M']
gfx=sorted(set(v['g'] for v in m.values()))
os.makedirs('raw/sprites_swf',exist_ok=True); os.makedirs('raw/sprites_staged',exist_ok=True)
PREF=['staticR','staticL','staticS','static','anim0R','walkR','walkS']
def one(g):
    k=f'resources/app/retroclient/clips/sprites/{g}.swf'
    if k not in files: return g,'absent'
    p=f'raw/sprites_swf/{g}.swf'
    if not os.path.exists(p): open(p,'wb').write(fetch(files,cl,k))
    d=open(p,'rb').read()
    for nm,bg in (('b',b'\0\0\0'),('w',b'\xff\xff\xff')):
        s,sym=staged(d,PREF,W=800,H=800,ox=400,oy=660,scale=3.0,bg=bg)
        if s is None:
            from swfstage import parse as sp, exports
            ex=exports(sp(d)[2]); s,sym=staged(d,list(ex)[:1],W=800,H=800,ox=400,oy=660,scale=3.0,bg=bg)
        if s is None: return g,'nosym'
        open(f'raw/sprites_staged/{g}{nm}.swf','wb').write(s)
    return g,sym
with ThreadPoolExecutor(8) as ex: res=list(ex.map(one,gfx))
import collections; print(collections.Counter(r[1] for r in res))
json.dump([g for g,s in res if s not in ('absent','nosym')],open('raw/sprites_staged/list.json','w'))

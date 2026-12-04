import glob, json, sys, os
from avm1 import load
out={}
for f in sorted(glob.glob(sys.argv[1]+'/*.swf')):
    try:
        e=load(f)
        out[int(e['id'])]={k:e.get(k) for k in ('width','height','mapData','bOutdoor','backgroundNum')}
    except Exception as ex: print(f,ex,file=sys.stderr)
json.dump(out,open(sys.argv[2],'w'))
print(len(out))

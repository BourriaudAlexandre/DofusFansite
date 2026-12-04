HASH="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"
HI={c:i for i,c in enumerate(HASH)}
def cell(s):
    v=[HI.get(ch,0) for ch in s]
    return dict(
        active=(v[0]&32)>>5, los=v[0]&1, groundLevel=v[1]&15, movement=(v[2]&56)>>3,
        ground=((v[0]&24)<<6)+((v[2]&7)<<6)+v[3],
        obj1=((v[0]&4)<<11)+((v[4]&1)<<12)+(v[5]<<6)+v[6],
        inter=(v[7]&2)>>1,
        obj2=((v[0]&2)<<12)+((v[7]&1)<<12)+(v[8]<<6)+v[9])
def cells(plain): return [cell(plain[i:i+10]) for i in range(0,len(plain)-9,10)]

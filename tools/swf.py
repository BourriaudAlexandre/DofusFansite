import sys, zlib, struct
def tags(path):
    d=open(path,'rb').read()
    if d[:3]==b'CWS': d=d[:8]+zlib.decompress(d[8:])
    nbits=d[8]>>3; rect=(5+4*nbits+7)//8; p=8+rect+4
    while p<len(d):
        h=struct.unpack_from('<H',d,p)[0]; p+=2
        code=h>>6; ln=h&63
        if ln==63: ln=struct.unpack_from('<I',d,p)[0]; p+=4
        yield code,d[p:p+ln]; p+=ln
        if code==0: break
if __name__=="__main__":
    for c,b in tags(sys.argv[1]): print(c,len(b),b[:60])

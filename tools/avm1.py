import sys, zlib, struct, json
from swf import tags

class Obj(dict): pass

def run(code, env):
    pool=[]; stack=[]; p=0; n=len(code)
    def getvar(name):
        if name not in env: env[name]=Obj()
        return env[name]
    while p<n:
        a=code[p]; p+=1
        ln=0
        if a>=0x80:
            ln=struct.unpack_from('<H',code,p)[0]; p+=2
        body=code[p:p+ln]; p+=ln
        if a==0: break
        elif a==0x88:
            cnt=struct.unpack_from('<H',body,0)[0]; q=2; pool=[]
            for _ in range(cnt):
                e=body.index(b'\0',q); pool.append(body[q:e].decode('utf-8','replace')); q=e+1
        elif a==0x96:
            q=0
            while q<len(body):
                t=body[q]; q+=1
                if t==0: e=body.index(b'\0',q); stack.append(body[q:e].decode('utf-8','replace')); q=e+1
                elif t==1: stack.append(struct.unpack_from('<f',body,q)[0]); q+=4
                elif t==2: stack.append(None)
                elif t==3: stack.append(None)
                elif t==4: stack.append(('reg',body[q])); q+=1
                elif t==5: stack.append(bool(body[q])); q+=1
                elif t==6:
                    b=body[q:q+8]; stack.append(struct.unpack('<d',b[4:]+b[:4])[0]); q+=8
                elif t==7: stack.append(struct.unpack_from('<i',body,q)[0]); q+=4
                elif t==8: stack.append(pool[body[q]]); q+=1
                elif t==9: stack.append(pool[struct.unpack_from('<H',body,q)[0]]); q+=2
                else: raise Exception('push type %d'%t)
        elif a==0x1C: stack.append(getvar(stack.pop()))
        elif a==0x1D: v=stack.pop(); env[stack.pop()]=v
        elif a==0x4E:
            k=stack.pop(); o=stack.pop()
            if isinstance(o,dict):
                if k not in o: o[k]=Obj()
                stack.append(o[k])
            else: stack.append(None)
        elif a==0x4F:
            v=stack.pop(); k=stack.pop(); o=stack.pop()
            if isinstance(o,dict): o[k]=v
        elif a==0x43:
            c=int(stack.pop()); o=Obj()
            for _ in range(c): v=stack.pop(); k=stack.pop(); o[k]=v
            stack.append(o)
        elif a==0x42:
            c=int(stack.pop()); stack.append([stack.pop() for _ in range(c)])
        elif a==0x40:
            name=stack.pop(); c=int(stack.pop()); args=[stack.pop() for _ in range(c)]
            stack.append(Obj())
        elif a==0x52:
            m=stack.pop(); o=stack.pop(); c=int(stack.pop()); [stack.pop() for _ in range(c)]; stack.append(None)
        elif a==0x3D:
            f=stack.pop(); c=int(stack.pop()); [stack.pop() for _ in range(c)]; stack.append(None)
        elif a==0x17: stack and stack.pop()
        elif a==0x3C: v=stack.pop(); env[stack.pop()]=v
        elif a==0x41: env[stack.pop()]=None
        elif a==0x12: stack.append(not stack.pop())
        elif a==0x0B: b=stack.pop(); x=stack.pop(); stack.append((x or 0)-(b or 0))
        elif a==0x47: b=stack.pop(); x=stack.pop(); stack.append(x+b if not isinstance(x,dict) else None)
        elif a==0x9D: stack.pop()  # If: ignore branch
        elif a==0x99: pass
        elif a==0x4C: stack.append(stack[-1])
        elif a==0x4D: stack[-1],stack[-2]=stack[-2],stack[-1]
        else:
            print('unknown action %#x'%a, file=sys.stderr)
    return env

def load(path):
    env={}
    for c,b in tags(path):
        if c==12: run(b,env)
    return env

if __name__=='__main__':
    env=load(sys.argv[1])
    def clean(o):
        if isinstance(o,dict): return {str(k if not isinstance(k,float) or k!=int(k) else int(k)):clean(v) for k,v in o.items()}
        if isinstance(o,list): return [clean(v) for v in o]
        if isinstance(o,float) and o==int(o): return int(o)
        return o
    print(json.dumps(clean(env),ensure_ascii=False)[:int(sys.argv[2]) if len(sys.argv)>2 else None])

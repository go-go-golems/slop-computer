import re,subprocess,sys,collections
pkgs=sys.argv[1:]
for it in range(10):
    out=subprocess.run(['go','vet','-tags','sqlite_fts5']+pkgs,capture_output=True,text=True,env={**__import__('os').environ,'GOWORK':'off'}).stderr
    errs=re.findall(r'^(?:vet: )?([\w/.]+\.go):(\d+):\d+: declared and not used: (\w+)',out,re.M)
    if not errs:
        print(out[:3000]); break
    by=collections.defaultdict(list)
    for f,l,v in errs: by[f].append((int(l),v))
    for f,items in by.items():
        lines=open(f).read().split('\n')
        for l,v in sorted(set(items),reverse=True):
            s=lines[l-1]
            if re.match(r'^\s*%s := req\.(Context|Principal)\s*$'%v,s) or re.match(r'^\s*%s := r\.(Context|Principal)\s*$'%v,s):
                del lines[l-1]
            elif re.search(r'\b%s, err :='%v,s) or re.search(r', %s, err :='%v,s):
                lines[l-1]=re.sub(r'\b%s(, err :=)'%v,r'_\1',s)
            else:
                print("cannot fix",f,l,v,s); 
        open(f,'w').write('\n'.join(lines))

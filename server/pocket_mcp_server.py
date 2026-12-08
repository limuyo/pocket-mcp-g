#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
import concurrent.futures as cf,hmac,json as js,os as O,platform as pf,re,secrets as sc,shutil as sh,socket as sk,subprocess as sp,sys,tempfile as tf,time as tm
from urllib import error as ue,parse as up,request as ur
from collections import namedtuple as nt
from http.server import BaseHTTPRequestHandler as BH,ThreadingHTTPServer as TH
op=O.path;rp,jn,isf,isd,ex,isl,eu,dn,lx,bn,gs=map(getattr,[op]*11,"realpath join isfile isdir exists islink expanduser dirname lexists basename getsize".split())
wh,mkd,rc,ty,L,SR,OS,VE,EX,UP=sh.which,O.makedirs,re.compile,type,len,sorted,OSError,ValueError,Exception,up.urlparse
ST=str;U,AJ,CT,AU,BR,RD,LH="utf-8","application/json","Content-Type","Authorization","Bearer ","[redacted]","127.0.0.1"
AC="Access-Control-";A=AC+"Allow-";CL,B,I,S,K,Z,N,D="Content-Length","boolean","integer","string",True,False,None,dict
SH=(("Cache-Control","no-store"),("X-Content-Type-Options","nosniff"));_JH=((CT,AJ+"; charset=utf-8"),)+SH
_CH=((A+"Methods","GET, POST, OPTIONS"),(A+"Headers",f"{AU}, {CT}, Mcp-Session-Id, MCP-Protocol-Version"),(AC+"Max-Age","600"))
NAME,VERSION,PROTOCOL="pocket-mcp-g","5.5.0","2025-11-25";CF=f"~/.config/{NAME}/";VTF=CF+"vscreen_token"
MAX_BODY=MAX_READ_FILE=MB=2<<20;RO=MAX_READ_OUT=32<<10;SF=MAX_SEARCH_FILE=512<<10;SO=64<<10;ML=10**7;VS_LO,VS_HI,VS_SHOT_MAX=18765,18774,5<<20
_FS=D(follow_symlinks=0);_VH=(LH,"localhost");SAFE={*_VH,"::1"};ORIG={f"https://{h}.google.com"for h in("gemini","aistudio")}
LOCAL_ORIGIN_RE,_WS,_SR,_U,_TR,_V=map(rc,(r"^http://(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$",r"[\s\x00-\x1f\\]",r"^[A-Za-z0-9._-]{1,128}\.(?:jpe?g|png|webp)$",r"\bav[sc]_[A-Za-z0-9._-]{4,}\b",r"^avs_([^_\s]+)_",r"(?i)^vscreen\s+"))
SKIP,_BX,_R,_K,_L,_NE,_M,_P,_Q=[set(x.split())for x in".git node_modules __pycache__ .cache .venv|png jpg jpeg gif webp ico mp3 mp4 wav mov zip tar gz 7z rar apk pdf woff woff2 ttf so pyc class|status diag apps permissions events tasks guide remembered help look zoom frames|fix elevate reset revoke|sound keep schedule|path query old_text command cmd|me_match matched token_known|battery-status clipboard-get toast|python3 git node rtk".split("|")]
_VS_CACHE,_RC,_LC={},{},{};_C=_VS_CACHE;_DE=(UnicodeDecodeError,js.JSONDecodeError);_TM=D(s=(S,"str"),i=(I,"int"),b=(B,"bool"));_PT={S:ST,I:int,B:bool};_Z=r"(?:\s|$|[;&|])";_F=r"-(?:[a-z]+|-[a-z-]+)"
BLOCKED_SHELL=[*map(rc,(r"(?i)--no-preserve-root",rf"(?i)(?:^|[;&|(`\s])rm\s+(?:{_F}\s+)*(?:-[a-z]*r[a-z]*|--recursive)(?:\s+{_F})*\s+(?:/+(?:\*|{_Z})|~(?:/\*|/?{_Z})|\$HOME\b|\$\{{HOME\}})",r"(?i)\bmkfs(?:\.[a-z0-9_+-]+)?\b",r"(?i)\bdd\b[^;&|]*\bif=",r":\(\)\s*\{",rf"\bch(?:mod\b[^;&|]*-[a-zA-Z]*R[^;&|]*\b777\b|own\b[^;&|]*-[a-zA-Z]*R)[^;&|]*\s/+{_Z}",r"(?i)>\s*/dev/(?:(?:[shv]|xv)d[a-z]|nvme\d|mmcblk\d|block/)"))]
class ToolError(EX):0
class BadArgsError(ToolError):0
TE=ToolError
class _NR(ur.HTTPRedirectHandler):redirect_request=lambda*a:_D("r")
_VO=ur.build_opener(ur.ProxyHandler({}),_NR())
ServerConfig=nt("C","root token enable_shell backup vscreen_url vscreen_token_file",defaults=(Z,Z,"",VTF))
def _D(m):raise TE(m)
en=lambda s:s.encode(U);J=lambda d:js.dumps(d,ensure_ascii=0,separators=(",",":"));_A=lambda:any(wh("termux-"+c)for c in _P)
_dec=lambda b:(b or b"").decode(U,"replace");_cl=lambda v,d,l,h:d if v is N else max(l,min(h,v))
_O=lambda i,r:D(jsonrpc="2.0",id=i,result=r);_E=lambda i,c,m:D(jsonrpc="2.0",id=i,error=D(code=c,message=m))
def _rr(r):
 if r not in _RC:_RC[r]=rp(r)
 return _RC[r]
_sr=lambda c,a,k="path",d=N:(r:=_rr(c.root),resolve_safe_path(r,a[k]if d is N else(a.get(k)or d)))
_H=lambda n:ty(n)is ST and".."not in n and _SR.fullmatch(n);_y=lambda c:eu(c.vscreen_token_file);_I=lambda t:m[1]if(m:=_TR.match(t or""))else""
def _J(b):
 try:return d if ty(d:=js.loads(b.decode(U)))is D else N
 except _DE:return N
def _aw(p,b,m=N):
 fd,t=tf.mkstemp(".p",dir=dn(p)or".")
 try:
  m is not N and O.chmod(t,m)
  with O.fdopen(fd,"wb")as f:f.write(b);f.flush();O.fsync(fd)
  O.replace(t,p)
 except EX:ex(t)and O.unlink(t);raise
def _wt(p,s):
 if isl(p):raise OS("symlink")
 (d:=dn(p))and mkd(d,0o700,1);_aw(p,en(s.strip()+"\n"),0o600)
def _rf(p):
 if not lx(p):return""
 if isl(p):raise OS("symlink")
 with O.fdopen(O.open(p,O.O_RDONLY|getattr(O,"O_NOFOLLOW",0)),encoding=U)as f:return f.read().strip()
allowed_origin=lambda o:o if o and(o in ORIG or((m:=LOCAL_ORIGIN_RE.match(o))and(not m[2]or 1<=int(m[2])<=65535)))else N
def is_safe_vscreen_url(u,b=0):
 if ty(u)is not ST or not u or _WS.search(u):return Z
 p=UP(u)
 try:q=p.port
 except VE:return Z
 return p.scheme=="http"and"@"not in p.netloc and p.username is p.password is N and p.hostname in _VH and q is not N and VS_LO<=q<=VS_HI and(not b or(p.path in("","/")and not(p.query or p.fragment or p.params)))
_su=is_safe_vscreen_url
def _vb(u):_su(u,1)or _D("url");p=UP(u);return f"http://{p.hostname}:{p.port}"
def classify_vscreen_cmd(c):
 if not(t:=_V.sub("",c.strip(),1).lower().split()if ty(c)is ST else[]):return"write"
 h,*r=t;f=r[0]if r else""
 return"destructive"if h in _K or(h=="stop"and{"-f","--force"}&set(r))or(h=="handoff"and f=="in")else"readOnly"if h in _R or(h=="act"and not f)or(h in _L or h=="note")and f in("","list")or(h,f)==("note","show")or(h=="task"and"cancel"not in r)else"write"
def _x(s,*x):
 for k in x:s=s.replace(k,RD)if k else s
 return _U.sub(RD,s)
def _vr(u,m="GET",d=N,h=N,o=5,l=MB,e=""):
 _su(u)or _D("url");q=ur.Request(u,d,{k:v for k,v in(h or{}).items()if k.lower()!="origin"},method=m)
 def g(r):y=r.headers.get;c=y(CL,"").strip();v=c.isdigit()and int(c)>l or L(b:=r.read(l+1))>l;return r.status,y(CT,""),b""if v else b,v
 try:
  with _VO.open(q,timeout=o)as r:return g(r)
 except ue.HTTPError as x:
  with x:return g(x)
 except(ue.URLError,OS)as x:_D(_x(ST(x),e))
def _vp(b,t=""):
 try:s,_,r,v=_vr(f"{b}/v2/ping"+(f"?me={up.quote(i,'')}&n={sc.token_hex(4)}"if(i:=_I(t))else""),o=.4,l=65536);return N if s!=200 or v else _J(r)
 except TE:return N
def _vd(c,t="",v=""):
 if s:=v or c.vscreen_url:b=_vb(s);return b,_vp(b,t)
 k,i,f=_y(c),_I(t),("",N)
 if(a:=_C.get(k))and(d:=_vp(a,t))is not N:return a,d
 _C.pop(k,0)
 for p in range(VS_LO,VS_HI+1):
  if(d:=_vp(b:=f"http://{LH}:{p}",t))is N:continue
  if i and(any(d.get(x)for x in _M)or d.get("me")in(K,i)):_C[k]=b;return b,d
  if not f[0]:f=(b,d)
  if not i:break
 if f[0]:_C[k]=f[0]
 return f
_vu=lambda c,t:_vb(c.vscreen_url)if c.vscreen_url else _C.get(_y(c))or _vd(c,t)[0]
def _vpg(c,t,v=""):b,g=_vd(c,t,v);return D(ok=g is not N,url=b,paired=bool(t),ping=js.loads(_x(J(g),t))if g is not N else N)
def _vs(d):
 m,s,o=d.get("images"),d.get("screen"),[]
 for x in(*(m if ty(m)is list else()),s.get("image")if ty(s)is D else""):
  u=x if ty(x)is ST else(x.get("url")or x.get("src")or""if ty(x)is D else"")
  if _su(u)and(p:=UP(u).path)[:9]=="/v2/shot/"and _H(n:=p[9:])and n not in o:o.append(n)
  if L(o)==4:break
 return o
_tr=lambda s,l:s if L(b:=en(s))<=l else b[:max(0,l-15)].decode(U,"ignore")+"\n...[truncated]"
def _in(r,c):
 try:return op.commonpath([r,c])==r
 except VE:return Z
_rl=lambda r,t:op.relpath(t,r).replace(O.sep,"/")
def resolve_safe_path(r,x,l=0):
 (ty(x)is not ST or not x or"\x00"in x)and _D("bad");(op.isabs(x)or x[0]in"/\\"or op.splitdrive(x)[0])and _D("abs")
 ".."in(s:=x.replace("\\","/").split("/"))and _D("..");c=[p for p in s if p and p!="."];y=_rr(r);j=q=jn(y,*c)if c else y
 while not lx(q)and(p:=dn(q))!=q:q=p
 _in(y,rp(q))or _D("symlink");t=rp(j);_in(y,t)or _D("out")
 return t if not l else(y,y)if not c else((t,jn(a,c[-1]))if _in(y,a:=rp(jn(y,*c[:-1]))if L(c)>1 else y)else _D("out"))
def _wr(c,t,b,r):
 _in(r,rp(dn(t)))or _D("out");m,k=N,0
 if isf(t):
  m=O.stat(t).st_mode&0o7777
  if c.backup:isl(f:=t+".bak")and _D("symlink");sh.copy2(t,f);k=1
 _aw(t,b,m);return k
def _rd(t,l):
 isf(t)or _D("file");e=f">{l}B";gs(t)>l and _D(e)
 with open(t,"rb")as f:b=f.read(l+1)
 L(b)>l and _D(e);b"\x00"in b and _D("Binary");return _dec(b)
_b=lambda n,w:BadArgsError(f"ERR bad_args({n}): {w}. Expected: {_SIG[n]}")
def _val(n,a):
 s=_SM[n];p=s["properties"]
 if u:=SR(a.keys()-p):raise _b(n,"unknown arg(s) "+",".join(u))
 if m:=[k for k in s.get("required",())if a.get(k)is N]:raise _b(n,"missing required "+",".join(m))
 for k,v in a.items():
  if v is N:continue
  if ty(v)is not _PT[t:=p[k]["type"]]:raise _b(n,f"'{k}' must be {t}")
  if v==""and k in _NE:raise _b(n,f"'{k}' must not be empty")
def _t0(c,a):
 g=a.get;r,b=_sr(c,a,"path",".");isd(b)or _D("dir");d,m,o=_cl(g("depth"),2,1,8),_cl(g("max_entries"),200,1,1000),[];k=(r,b,d,m);n=tm.monotonic()
 if(x:=_LC.get(k))and n-x[0]<2:return x[1]
 def w(u,l):
  try:z=SR(O.scandir(u),key=lambda e:(not e.is_dir(**_FS),e.name.lower()))
  except OS:return
  for e in z:
   if e.name in SKIP or(e.is_symlink()and not _in(r,rp(e.path))):continue
   i=e.is_dir(**_FS);o.append(_rl(r,p:=e.path)+("/"if i else""))
   if L(o)<m and i and l<d:w(p,l+1)
   if L(o)>=m:return
 w(b,1);L(o)>=m and o.append(f"...[truncated at {m}]");v="\n".join(o)or"(empty)";_LC[k]=(n,v);return v
def _t1(c,a):
 g=a.get;s=_cl(g("start_line"),1,1,ML);e=_cl(g("end_line"),min(s+399,ML),1,ML)
 if e<s:raise _b("fs_read","end_line must be >= start_line")
 l=_rd(_sr(c,a)[1],MB).splitlines();return _tr("\n".join(x),RO)if(x:=[f"L{i}: {v}"for i,v in enumerate(l[s-1:e],s)])else f"(no lines; total {L(l)} lines)"
def _t2(c,a):
 g=a.get;rr,b=_sr(c,a,"path",".");ex(b)or _D("m");m=_cl(g("max_results"),50,1,500);cs=g("case_sensitive");f=(lambda s:s)if cs else ST.lower;q,h,fl,st=f(a["query"]),[],[],[0];qb=en(q)if q.isascii()else 0;ad=lambda x:(h.append(x),L(h)>=m)[1]
 def af(p,n,r,e=0):
  if q in f(n)and ad(f"[name] {_rl(rr,p)}"):return 1
  try:
   if(e.is_file(**_FS)if e else isf(r))and op.splitext(n)[1][1:].lower()not in _BX and(e.stat(**_FS).st_size if e else gs(r))<=SF:fl.append((p,r))
  except OS:0
 def sc(it):
  if st[0]:return()
  p,r=it
  try:
   with open(r,"rb")as o:w=o.read(SF+1)
  except OS:return()
  if L(w)>SF or b"\x00"in w or(qb not in(w if cs else w.lower())if qb else q not in f(t:=_dec(w))):return()
  k=_rl(rr,p);return[f"[content] {k}:L{i}: {x[:240]}{'...'if L(x)>240 else''}"for i,x in enumerate((_dec(w)if qb else t).splitlines(),1)if q in f(x)][:m]
 def wk(u):
  try:es=SR(O.scandir(u),key=lambda e:e.name)
  except OS:return
  ds=[]
  for e in es:
   if(n:=e.name)in SKIP:continue
   p=e.path
   try:
    s=e.is_symlink();r=rp(p)if s else p
    if s and not _in(rr,r):continue
    d=isd(r)if s else e.is_dir(**_FS)
   except OS:continue
   if d:
    if q in f(n)and ad(f"[name] {_rl(rr,p)}/"):return
    s or ds.append(r)
   elif af(p,n,r,0 if s else e):return
  for d in ds:L(h)<m and wk(d)
 def rn(it):
  for z in it:
   for y in z:
    if ad(y):st[0]=1;return
 af(b,bn(b),b)if isf(b)else isd(b)and wk(b)
 if L(h)<m:
  if L(fl)>=24:
   with cf.ThreadPoolExecutor(8)as tp:rn(tp.map(sc,fl))
  else:rn(map(sc,fl))
 return _tr("\n".join(h),RO)if h else"No matches."
def _t3(c,a):r,t=_sr(c,a);ex(t)or _D("m");s=O.stat(t);return J(D(path=_rl(r,t),type="dir"if isd(t)else"file"if isf(t)else _D("t"),size=s.st_size,mtime=round(s.st_mtime,3)))
_t4=lambda c,_:J(D(platform=pf.platform(),storage_free_mb=sh.disk_usage(c.root).free>>20,tools={**{k:bool(wh(k))for k in _Q},"termux_api":_A()},shell_enabled=c.enable_shell))
def _t5(c,a):
 r,t=_sr(c,a);(t==r or isd(t))and _D("dir");p=dn(t)
 ex(p)or(a.get("create_dirs")is Z and _D("p"),mkd(p,exist_ok=1));isd(p)or _D("dir")
 b=en(a["content"]);k=_wr(c,t,b,r);_LC.clear();return f"Wrote {L(b)}B to {_rl(r,t)}"+(" (backup created)"if k else"")
def _t6(c,a):
 rr,t=_sr(c,a);o,w,r=a["old_text"],a["new_text"],bool(a.get("replace_all"));x=_rd(t,MB);(n:=x.count(o))or _D("m");n>1 and not r and _D(f"matched {n} times")
 _wr(c,t,en(x.replace(o,w,-1 if r else 1)),rr);_LC.clear();return f"Patched {_rl(rr,t)} ({n if r else 1} replacement(s))"
def _t7(c,a):r,t=_sr(c,a);ex(t)and not isd(t)and _D("d");mkd(t,exist_ok=1);_LC.clear();return f"Created {_rl(r,t)}"
def _t8(c,a):
 rr=_rr(c.root);r,f=resolve_safe_path(rr,a["path"],1);rr in(r,f)and _D("r");lx(f)or _D("m");k=_rl(rr,f);d=isd(f)and not isl(f)
 if d:O.listdir(f)and _D("ne");O.rmdir(f)
 else:O.unlink(f)
 _LC.clear();return f"Deleted {k}{'/'if d else''}"
def _t9(c,a):
 c.enable_shell or _D("--enable-shell");cm=a["command"];any(r.search(cm)for r in BLOCKED_SHELL)and _D("guard");isd(w:=_sr(c,a,"cwd",".")[1])or _D("cwd");o=_cl(a.get("timeout_sec"),30,1,120)
 try:p=sp.run(cm,shell=1,cwd=w,stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.STDOUT,timeout=o);r=p.returncode;b,h=p.stdout,f"exit_code: {r}\n"
 except sp.TimeoutExpired as x:r,b,h=1,x.output,f"exit_code: -1 (timeout {o}s)\n"
 return h+_tr(_dec(b),SO-L(h)),r!=0
def _t10(c,a):
 if not(t:=_rf(k:=_y(c))):return"Error: phone_vscreen_pair",K
 b=_vu(c,t)or _D("u");y=en(J(D(cmd=a["cmd"],session=a.get("session")or"pocketmcp",request_id="p-"+sc.token_hex(6))))
 try:s,_,r,v=_vr(b+"/v2/run","POST",y,{AU:BR+t,CT:AJ,"X-VScreen-Lang":"zh"},75,MB,t)
 except TE:c.vscreen_url or _C.pop(k,0);raise
 v and _D(">2M")
 if not(d:=_J(r)):return _x(_dec(r),t),s>=400
 g=d.get;x=_x(ST(w if ty(w:=g("text"))is ST else g("error")or J(d)),t);ok=g("ok")is not Z and s<400
 if not ok:x+=f"\n[code={g('code')or s} next={g('next')or''}]"
 if a.get("attach_shot")is not Z and(q:=_vs(d)):x+=f"\n[vscreen_shots: {','.join(q)}]"
 return x.lstrip("\n"),not ok
def _t11(c,a):
 u,d,i=((a.get(k)or"").strip()for k in("url","code","token"));y=_vb(u)if u else"";k=_y(c)
 if d:
  d[:4]=="avc_"or _D("avc_");b=y or _vd(c)[0]or _D("u");s,_,r,v=_vr(b+"/v2/pair/exchange","POST",en(J(D(code=d))),{CT:AJ},10,65536,d)
  j=N if v else _J(r);g=(j or{}).get;z=g("token");z=z.strip()if ty(z)is ST else""
  if s>=400 or g("ok")is Z or not z:return"Error: "+_x(ST(g("error")or g("code")or s),d,z),K
  _wt(k,z);_C[k]=b;return _x(J(D(ok=K,paired=K,url=b,token_id=g("token_id")or g("id")or _I(z),level=g("level")or g("scope")or"")),d,z)
 i and _wt(k,i);t=i or _rf(k);r=_vpg(c,t,y)
 if w:=r["url"]if i else y:_C[k]=w
 return J({**r,"token_id":_I(t)})
TOOL_SPECS,TOOL_MAP,_SM,_SIG=[],{},{},{}
for _i,_w in enumerate("fs_list 10 path=.,depth:i=2,max_entries:i=200|fs_read 10 path,start_line:i=1,end_line:i=400|fs_search 10 query,path=.,max_results:i=50,case_sensitive:b=0|fs_stat 10 path|phone_info 10|fs_write 00 path,content,create_dirs:b=1|fs_patch 00 path,old_text,new_text,replace_all:b=0|fs_mkdir 00 path|fs_delete 01 path|shell_run 01 command,cwd=.,timeout_sec:i=30|phone_vscreen 00 cmd,session=pocketmcp,attach_shot:b=1|phone_vscreen_pair 01 code=,token=,url=".split("|")):
 _n,_f,*_r=_w.split();_p,_q,_g={},[],[]
 for _z in(_r[0].split(",")if _r else()):
  _l,*_d=_z.split("=",1);_k,*_c=_l.split(":");_c=_c[0]if _c else"s";_j,_t=_TM[_c]
  _p[_k]=D(type=_j,**(D(default=int(_v)if _c=="i"else _v=="1"if _c=="b"else _v)if _d and(_v:=_d[0])else{}));_d or _q.append(_k);_g.append(f"{_k}{'?'if _d else''}:{_t}")
 _s=D(type="object",properties=_p,**(D(required=_q)if _q else{}));TOOL_SPECS.append(D(name=_n,description=_n,readOnly=_f[0]=="1",destructive=_f[1]=="1",inputSchema=_s));TOOL_MAP[_n]=globals()[f"_t{_i}"];_SM[_n]=_s;_SIG[_n]=f"{_n}({', '.join(_g)})"
def dispatch_rpc(c,q):
 g=q.get;i,m=g("id"),g("method")
 if g("jsonrpc")!="2.0"or ty(m)is not ST:return 400,_E(N,-32600,"req")
 if"id"not in q and m[:14]=="notifications/":return 202,N
 if m=="initialize":return 200,_O(i,D(protocolVersion=PROTOCOL,capabilities=D(tools={}),serverInfo=D(name=NAME,version=VERSION)))
 if m=="tools/list":return 200,_O(i,D(tools=TOOL_SPECS))
 if m!="tools/call":return 200,_E(i,-32601,m)
 p=g("params")
 if ty(p)is not D or ty(n:=p.get("name"))is not ST or ty(a:={}if p.get("arguments")is N else p["arguments"])is not D or not(f:=TOOL_MAP.get(n)):return 200,_E(i,-32602,"p")
 try:_val(n,a);r=f(c,a);x,e=r if ty(r)is tuple else(r,Z)
 except BadArgsError as y:x,e=ST(y),K
 except(TE,VE,OS)as y:x,e=f"Error: {y}",K
 return 200,_O(i,D(content=[D(type="text",text=x)],isError=e))
class PocketMCPServer(TH):
 allow_reuse_address=daemon_threads=1
 def __init__(s,a,c):s.address_family=sk.AF_INET6 if":"in a[0]else sk.AF_INET;s.config=c;super().__init__(a,PocketMCPHandler)
class PocketMCPHandler(BH):
 protocol_version="HTTP/1.1"
 log_message=lambda s,f,*a:sys.stderr.write(f"[{NAME}] {f%a}\n")
 _au=lambda s:L(p:=s.headers.get(AU,"").split(" ",1))==2 and p[0].lower()=="bearer"and hmac.compare_digest(en(p[1]),en(s.server.config.token))
 _e=lambda s,t,l=0:s._js(t,D(error=ST(t)),l)
 def _tx(s,t,b=b"",h=(),l=0,c=1):
  s.send_response(t);w=s.send_header
  if c and(o:=allowed_origin(s.headers.get("Origin"))):w(A+"Origin",o);w("Vary","Origin")
  for k,v in h:w(k,v)
  w(CL,L(b))
  if l:s.close_connection=K;w("Connection","close")
  s.end_headers();b and s.wfile.write(b)
 _js=lambda s,t,d,l=0:s._tx(t,en(J(d)),_JH,l)
 def do_OPTIONS(s):
  g=s.headers.get;r=g("Origin");o=allowed_origin(r)
  if r and not o:return s._tx(403,c=0)
  s._tx(204,h=(_CH+(((A+"Private-Network","true"),)if g(AC+"Request-Private-Network","").lower()=="true"else()))if o else())
 def do_GET(s):
  p,c,e=UP(s.path).path,s.server.config,s._e
  if p=="/health":return s._js(200,D(ok=K,name=NAME,version=VERSION,protocol=PROTOCOL,root_name=bn(c.root.rstrip(O.sep))or O.sep,shell_enabled=c.enable_shell,termux_api=_A(),rtk=bool(wh("rtk")),vscreen_relay=K))
  if p[:9]=="/vscreen/":
   if not s._au():return e(401,1)
   t=_rf(_y(c))
   q=p[9:]
   if q=="ping":return s._js(200,_vpg(c,t))
   if q[:5]=="shot/":
    if not _H(n:=q[5:]):return e(400)
    if not t:return e(503)
    if not(b:=_vu(c,t)):return e(502)
    try:u,y,r,v=_vr(f"{b}/v2/shot/{n}",h={AU:BR+t},o=15,l=VS_SHOT_MAX,e=t)
    except TE:return e(502)
    return e(413,1)if v else s._tx(200,r,((CT,y or"image/jpeg"),)+SH)if u==200 else e(u if 400<=u<600 else 502)
  e(404)
 def do_POST(s):
  e=lambda t,c,l=0:s._js(t,_E(N,c,ST(t)),l)
  if UP(s.path).path!="/mcp":return s._e(404,1)
  if not s._au():return e(401,-32001,1)
  try:n=int(s.headers.get(CL,-1))
  except VE:n=-1
  if n<0 or n>MB:return e(400 if n<0 else 413,-32700 if n<0 else-32002,1)
  try:q=js.loads(s.rfile.read(n).decode(U))
  except _DE:return e(400,-32700)
  if ty(q)is not D:return e(400,-32600)
  t,r=dispatch_rpc(s.server.config,q);s._tx(t)if r is N else s._js(t,r)
def load_or_create_token(g,f):
 if g and(g:=g.strip()):return g,Z
 if o:=_rf(p:=eu(f)):O.chmod(p,0o600);return o,Z
 _wt(p,t:=sc.token_urlsafe(32));return t,K
def main(v=N):
 a=D(zip("host port root token token-file vscreen-url vscreen-token-file enable-shell backup allow-unsafe-bind".split(),(LH,3847,".","",CF+"token","",VTF,Z,Z,Z)))
 e=lambda m:(sys.stderr.write(m+"\n"),2)[1];it=iter(sys.argv[1:]if v is N else v)
 try:
  for x in it:
   k,*w=x[2:].split("=",1)
   if x[:2]!="--"or k not in a:return e(f"Bad arg: {x}")
   a[k]=K if ty(a[k])is bool else(int if k=="port"else ST)(w[0]if w else next(it))
 except(StopIteration,VE):return e("Bad arg")
 h,pt,rt,tk,f,vu,vf,es,bk,ub=a.values()
 if h.strip().lower()not in SAFE and not ub:return e(f"Refusing '{h}'")
 try:vu=_vb(vu)if vu else""
 except TE:return e(f"Refusing '{vu}'")
 if not isd(rr:=rp(eu(rt))):return e(f"Missing root: {rr}")
 t,cr=load_or_create_token(tk,f);cr and print(f"Token (0600): {t}",flush=1)
 s=PocketMCPServer((h,pt),ServerConfig(rr,t,es,bk,vu,vf));print(f"{NAME} v{VERSION} http://{f'[{h}]'if':'in h else h}:{pt}",flush=1)
 try:s.serve_forever()
 except KeyboardInterrupt:0
 finally:s.server_close()
 return 0
if __name__=="__main__":sys.exit(main())

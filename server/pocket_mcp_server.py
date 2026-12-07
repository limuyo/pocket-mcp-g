#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
import hmac,json as js,os as O,platform as pf,re,secrets as sc_,shutil as sh,socket as sk,stat,subprocess as sp,sys,tempfile as tf,urllib.error as ue,urllib.parse as up,urllib.request as ur
from collections import namedtuple as nt
from http.server import BaseHTTPRequestHandler as BH,ThreadingHTTPServer as TH
op=O.path;rp,jn,isf,isd,ex,isl,eu,dn,lx,bn,gs=map(getattr,[op]*11,"realpath join isfile isdir exists islink expanduser dirname lexists basename getsize".split())
wh,jd,mkd,chm,unl,fdo,rc,ty,L,SR,OS,VE,EX,UP=sh.which,js.dumps,O.makedirs,O.chmod,O.unlink,O.fdopen,re.compile,type,len,sorted,OSError,ValueError,Exception,up.urlparse
U,AJ,CT,AU,BR,RD,LH="utf-8","application/json","Content-Type","Authorization","Bearer ","[redacted]","127.0.0.1"
AC="Access-Control-";A=AC+"Allow-";CL,B,I,S,K,Z,N,D="Content-Length","boolean","integer","string",True,False,None,dict
SH=(("Cache-Control","no-store"),("X-Content-Type-Options","nosniff"))
NAME,VERSION,PROTOCOL="pocket-mcp-g","5.0.0","2025-11-25";CF=f"~/.config/{NAME}/";VTF=CF+"vscreen_token"
MB=MAX_BODY=RF=MAX_READ_FILE=2<<20;RO=MAX_READ_OUT=32<<10;SF=MAX_SEARCH_FILE=512<<10;SO=MAX_SHELL_OUT=64<<10;ML=10_000_000;VS_LO,VS_HI,VS_SHOT_MAX=18765,18774,5<<20
SKIP={".git","node_modules","__pycache__"};_FS=D(follow_symlinks=0);SAFE={LH,"::1","localhost"};ORIG={"https://gemini.google.com","https://aistudio.google.com"}
LOCAL_ORIGIN_RE=rc(r"^http://(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$")
_WS,_SR,_VSR=rc(r"[\s\x00-\x1f\\]"),rc(r"^[A-Za-z0-9._-]{1,128}\.(?:jpe?g|png|webp)$"),rc(r"\bav[sc]_[A-Za-z0-9._-]{4,}\b")
_VRO=set("status diag apps permissions events tasks guide remembered help look zoom frames".split())
_VS_CACHE={};_DE=(UnicodeDecodeError,js.JSONDecodeError);_NE=set("path query old_text command cmd".split());_TM=D(s=(S,"str"),i=(I,"int"),b=(B,"bool"));_PT={S:str,I:int,B:bool};_Z=r"(?:\s|$|[;&|])";_F=r"-(?:[a-z]+|-[a-z-]+)"
BLOCKED_SHELL=[rc(p,f)for p,f in((r"--no-preserve-root",2),(rf"(?:^|[;&|(`\s])rm\s+(?:{_F}\s+)*(?:-[a-z]*r[a-z]*|--recursive)(?:\s+{_F})*\s+(?:/+(?:\*|{_Z})|~(?:/\*|/?{_Z})|\$HOME\b|\$\{{HOME\}})",2),(r"\bmkfs(?:\.[a-z0-9_+-]+)?\b",2),(r"\bdd\b[^;&|]*\bif=",2),(r":\(\)\s*\{",0),(rf"\bch(?:mod\b[^;&|]*-[a-zA-Z]*R[^;&|]*\b777\b|own\b[^;&|]*-[a-zA-Z]*R)[^;&|]*\s/+{_Z}",0),(r">\s*/dev/(?:(?:[shv]|xv)d[a-z]|nvme\d|mmcblk\d|block/)",2))]
class ToolError(EX):pass
class BadArgsError(ToolError):pass
TE=ToolError
class _NR(ur.HTTPRedirectHandler):redirect_request=lambda*a:_die("r")
_VO=ur.build_opener(ur.ProxyHandler({}),_NR())
ServerConfig=nt("C","root token enable_shell backup vscreen_url vscreen_token_file",defaults=(Z,Z,"",VTF))
def _die(m):raise TE(m)
en=lambda s:s.encode(U);J=lambda d:jd(d,ensure_ascii=0);_tapi=lambda:any(wh("termux-"+c)for c in"battery-status clipboard-get toast".split())
_dec=lambda b:(b or b"").decode(U,"replace");_cl=lambda v,d,l,h:d if v is N else max(l,min(h,v))
_ok=lambda i,r:D(jsonrpc="2.0",id=i,result=r);_err=lambda i,c,m:D(jsonrpc="2.0",id=i,error=D(code=c,message=m))
_sp=lambda c,a,k="path",d=N:resolve_safe_path(c.root,a[k]if d is N else(a.get(k)or d));_ssh=lambda n:ty(n)is str and".."not in n and bool(_SR.fullmatch(n))
_vtf=lambda c:eu(c.vscreen_token_file);_tid=lambda t:m[1]if(m:=re.match(r"^avs_([^_\s]+)_",t or""))else""
def _jld(b):
 try:return d if ty(d:=js.loads(b.decode(U)))is D else N
 except _DE:return N
def _aw(p,b,m=N):
 fd,t=tf.mkstemp(".p",dir=dn(p)or".")
 try:
  m is not N and chm(t,m)
  with fdo(fd,"wb")as f:f.write(b);f.flush();O.fsync(f.fileno())
  O.replace(t,p)
 except EX:ex(t)and unl(t);raise
def _wt(p,s):
 if isl(p):raise OS("symlink")
 dn(p)and mkd(dn(p),0o700,1);_aw(p,en(s.strip()+"\n"),0o600)
def _rf(p):
 if not lx(p):return""
 if isl(p):raise OS("symlink")
 with fdo(O.open(p,O.O_RDONLY|getattr(O,"O_NOFOLLOW",0)),"r",encoding=U)as f:return f.read().strip()
allowed_origin=lambda o:o if o and(o in ORIG or((m:=LOCAL_ORIGIN_RE.match(o))and(not m[2]or 1<=int(m[2])<=65535)))else N
def is_safe_vscreen_url(u,b=0):
 if ty(u)is not str or not u or _WS.search(u):return Z
 p=UP(u)
 try:q=p.port
 except VE:return Z
 return p.scheme=="http"and"@"not in p.netloc and p.username is p.password is N and p.hostname in{LH,"localhost"}and q is not N and VS_LO<=q<=VS_HI and(not b or(p.path in{"","/"}and not(p.query or p.fragment or p.params)))
_su=is_safe_vscreen_url;_vb=lambda u:f"http://{UP(u).hostname}:{UP(u).port}"if _su(u,1)else _die("url")
def classify_vscreen_cmd(c):
 if not(t:=re.sub(r"^vscreen\s+","",c.strip(),1,2).lower().split()if ty(c)is str else[]):return"write"
 h,*r=t;f=r[:1]
 return"destructive"if h in"fix elevate reset revoke".split()or(h=="stop"and{"--force","-f"}&set(r))or(h=="handoff"and f==["in"])else"readOnly"if h in _VRO or(h=="act"and not r)or(h in"sound keep schedule".split()and f in([],["list"]))or(h=="note"and f in([],["list"],["show"]))or(h=="task"and"cancel"not in r)else"write"
def _vss(s,*x):
 for k in x:s=s.replace(k,RD)if k else s
 return _VSR.sub(RD,s)
def _vr(u,m="GET",d=N,h=N,o=5,l=MB,e=""):
 _su(u)or _die("url");q=ur.Request(u,d,{k:v for k,v in(h or{}).items()if k.lower()!="origin"},method=m)
 def g(r):y=r.headers.get;c=y(CL,"").strip();return(r.status,y(CT,""),b"",1)if(c.isdigit()and int(c)>l)or L(b:=r.read(l+1))>l else(r.status,y(CT,""),b,0)
 try:
  with _VO.open(q,timeout=o)as r:return g(r)
 except ue.HTTPError as x:
  try:return g(x)
  finally:x.close()
 except(ue.URLError,OS)as x:_die(_vss(str(x),e))
def _vp(b,t=""):
 try:s,_,r,v=_vr(f"{b}/v2/ping"+(f"?me={up.quote(i,'')}&n={sc_.token_hex(4)}"if(i:=_tid(t))else""),o=.4,l=65536);return N if s!=200 or v else _jld(r)
 except TE:return N
def _vd(c,t="",v=""):
 if v or c.vscreen_url:b=_vb(v or c.vscreen_url);return b,_vp(b,t)
 k,i,f=_vtf(c),_tid(t),("",N)
 if(a:=_VS_CACHE.get(k))and(d:=_vp(a,t))is not N:return a,d
 _VS_CACHE.pop(k,0)
 for p in range(VS_LO,VS_HI+1):
  if(d:=_vp(b:=f"http://{LH}:{p}",t))is N:continue
  if i and(any(d.get(x)for x in"me_match matched token_known".split())or d.get("me")in(K,i)):_VS_CACHE[k]=b;return b,d
  if not f[0]:f=(b,d)
  if not i:break
 f[0]and _VS_CACHE.__setitem__(k,f[0]);return f
_vu=lambda c,t:_vb(c.vscreen_url)if c.vscreen_url else _VS_CACHE.get(_vtf(c))or _vd(c,t)[0]
_vpg=lambda c,t,v="":(lambda b,g:D(ok=g is not N,url=b,paired=bool(t),ping=js.loads(_vss(J(g),t))if g is not N else N))(*_vd(c,t,v))
def _vs(d):
 m,s,o=d.get("images"),d.get("screen"),[]
 for x in(*(m if ty(m)is list else()),s.get("image")if ty(s)is D else""):
  u=x if ty(x)is str else(x.get("url")or x.get("src")or""if ty(x)is D else"")
  if _su(u)and(p:=UP(u).path).startswith("/v2/shot/")and _ssh(n:=p[9:])and n not in o:o.append(n)
 return o[:4]
_tr=lambda s,l,f="\n...[truncated]":s if L(b:=en(s))<=l else b[:max(0,l-L(f))].decode(U,"ignore")+f
def _in(r,c):
 try:return op.commonpath([r,c])==r
 except VE:return Z
_rl=lambda r,t:op.relpath(t,rp(r)).replace(O.sep,"/")
def resolve_safe_path(r,x,l=0):
 (ty(x)is not str or not x or"\x00"in x)and _die("bad");(op.isabs(x)or x[0]in"/\\"or op.splitdrive(x)[0])and _die("abs")
 ".."in(s:=x.replace("\\","/").split("/"))and _die("..");c=[p for p in s if p not in{"","."}];y=rp(r);j=q=jn(y,*c)if c else y
 while not lx(q)and dn(q)!=q:q=dn(q)
 _in(y,rp(q))or _die("symlink");t=rp(j);_in(y,t)or _die("out")
 return t if not l else(y,y)if not c else((t,jn(a,c[-1]))if _in(y,a:=rp(jn(y,*c[:-1]))if L(c)>1 else y)else _die("out"))
def _wr(c,t,s):
 _in(c.root,rp(dn(t)))or _die("out");m,b=N,0
 if isf(t):
  m=stat.S_IMODE(O.stat(t).st_mode)
  if c.backup:isl(f:=t+".bak")and _die("symlink");sh.copy2(t,f);b=1
 _aw(t,en(s),m);return b
def _rd(t,l):
 isf(t)or _die("file");gs(t)>l and _die(f">{l}B")
 with open(t,"rb")as f:b=f.read(l+1)
 L(b)>l and _die(f">{l}B");b"\x00"in b and _die("Binary");return _dec(b)
_bad=lambda n,w:BadArgsError(f"ERR bad_args({n}): {w}. Expected: {_SIG[n]}")
def _val(n,a):
 s=_SM[n];p=s["properties"]
 if u:=SR(k for k in a if k not in p):raise _bad(n,"unknown arg(s) "+",".join(u))
 if m:=[k for k in s.get("required",())if a.get(k)is N]:raise _bad(n,"missing required "+",".join(m))
 for k,v in a.items():
  if v is N:continue
  if ty(v)is not _PT[t:=p[k]["type"]]:raise _bad(n,f"'{k}' must be {t}")
  if v==""and k in _NE:raise _bad(n,f"'{k}' must not be empty")
def _t0(c,a):
 g=a.get;isd(b:=_sp(c,a,"path","."))or _die("dir");d,m,o=_cl(g("depth"),2,1,8),_cl(g("max_entries"),200,1,1000),[]
 def w(u,l):
  if l>d or L(o)>=m:return
  try:z=SR(O.scandir(u),key=lambda e:(not e.is_dir(**_FS),e.name.lower()))
  except PermissionError:return
  for e in z:
   if e.name in SKIP or not _in(c.root,rp(e.path)):continue
   i=e.is_dir(**_FS);o.append(_rl(c.root,e.path)+("/"if i else""))
   if L(o)>=m:return
   i and not e.is_symlink()and l<d and w(e.path,l+1)
 w(b,1);L(o)>=m and o.append(f"...[truncated at {m}]");return"\n".join(o)or"(empty)"
def _t1(c,a):
 g=a.get;s=_cl(g("start_line"),1,1,ML);e=_cl(g("end_line"),min(s+399,ML),1,ML)
 if e<s:raise _bad("fs_read","end_line must be >= start_line")
 l=_rd(_sp(c,a),RF).splitlines();return _tr("\n".join(x),RO)if(x:=[f"L{i}: {l[i-1]}"for i in range(s,min(e,L(l))+1)])else f"(no lines; total {L(l)} lines)"
def _t2(c,a):
 g=a.get;ex(b:=_sp(c,a,"path","."))or _die("m");m,z=_cl(g("max_results"),50,1,500),bool(g("case_sensitive",0));f=lambda s:s if z else s.lower();q,h=f(a["query"]),[];ad=lambda x:(h.append(x),L(h)>=m)[1]
 def sc(p):
  if L(h)>=m or not _in(c.root,r:=rp(p)):return
  k=_rl(c.root,p)
  if(q in f(bn(p))and ad(f"[name] {k}"))or not isf(r):return
  try:
   if gs(r)>SF:return
   with open(r,"rb")as o:w=o.read(SF+1)
  except OS:return
  if L(w)>SF or b"\x00"in w:return
  for i,x in enumerate(_dec(w).splitlines(),1):
   if q in f(x)and ad(f"[content] {k}:L{i}: {x[:240]}{'...'if L(x)>240 else''}"):return
 if isf(b):sc(b)
 elif isd(b):
  for u,ds,fs in O.walk(b):
   ds[:]=SR(d for d in ds if d not in SKIP and _in(c.root,rp(jn(u,d))))
   for d in ds:
    if L(h)>=m or(q in f(d)and ad(f"[name] {_rl(c.root,jn(u,d))}/")):break
   for y in SR(fs):sc(jn(u,y))
 return _tr("\n".join(h),RO)if h else"No matches."
_t3=lambda c,a:(ex(t:=_sp(c,a))or _die("m"),jd(D(path=_rl(c.root,t),type="dir"if isd(t)else"file"if isf(t)else _die("t"),size=(s:=O.stat(t)).st_size,mtime=round(s.st_mtime,3))))[1]
_t4=lambda c,_:jd(D(platform=pf.platform(),storage_free_mb=sh.disk_usage(c.root).free>>20,tools={**{k:bool(wh(k))for k in"python3 git node rtk".split()},"termux_api":_tapi()},shell_enabled=c.enable_shell))
def _t5(c,a):
 ((t:=_sp(c,a))==c.root or isd(t))and _die("dir");p=dn(t)
 if not ex(p):a.get("create_dirs")is Z and _die("p");mkd(p,exist_ok=1)
 elif not isd(p):_die("dir")
 return f"Wrote {L(en(a['content']))}B to {_rl(c.root,t)}"+(" (backup created)"if _wr(c,t,a["content"])else"")
def _t6(c,a):
 t=_sp(c,a);o,w,r=a["old_text"],a["new_text"],bool(a.get("replace_all",0));x=_rd(t,RF);(n:=x.count(o))or _die("m");n>1 and not r and _die(f"matched {n} times")
 _wr(c,t,x.replace(o,w)if r else x.replace(o,w,1));return f"Patched {_rl(c.root,t)} ({n if r else 1} replacement(s))"
_t7=lambda c,a:(ex(t:=_sp(c,a))and not isd(t)and _die("d"),mkd(t,exist_ok=1),f"Created {_rl(c.root,t)}")[2]
def _t8(c,a):
 r,f=resolve_safe_path(c.root,a["path"],1);(r==c.root or f==c.root)and _die("r");lx(f)or _die("m");k=_rl(c.root,f)
 if isd(f)and not isl(f):O.listdir(f)and _die("ne");O.rmdir(f);return f"Deleted {k}/"
 unl(f);return f"Deleted {k}"
def _t9(c,a):
 c.enable_shell or _die("--enable-shell");any(r.search(a["command"])for r in BLOCKED_SHELL)and _die("guard");isd(w:=_sp(c,a,"cwd","."))or _die("cwd");o=_cl(a.get("timeout_sec"),30,1,120)
 try:p=sp.run(a["command"],shell=1,cwd=w,stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.STDOUT,timeout=o);r,b,h=p.returncode,p.stdout,f"exit_code: {p.returncode}\n"
 except sp.TimeoutExpired as x:r,b,h=1,x.output,f"exit_code: -1 (timeout {o}s)\n"
 return h+_tr(_dec(b),SO-L(h)),r!=0
def _t10(c,a):
 if not(t:=_rf(_vtf(c))):return"Error: phone_vscreen_pair",K
 b=_vu(c,t)or _die("u");y=en(J(D(cmd=a["cmd"],session=a.get("session")or"pocketmcp",request_id="p-"+sc_.token_hex(6))))
 try:s,_,r,v=_vr(b+"/v2/run","POST",y,{AU:BR+t,CT:AJ,"X-VScreen-Lang":"zh"},75,MB,t)
 except TE:c.vscreen_url or _VS_CACHE.pop(_vtf(c),0);raise
 v and _die(">2M")
 if not(d:=_jld(r)):return _dec(r).replace(t,RD),s>=400
 g=d.get;x=str(d["text"]if ty(g("text"))is str else g("error")or J(d)).replace(t,RD);ok=g("ok")is not Z and s<400
 if not ok:x+=f"\n[code={g('code')or s} next={g('next')or''}]"
 if a.get("attach_shot")is not Z and(q:=_vs(d)):x+=f"\n[vscreen_shots: {','.join(q)}]"
 return x.lstrip("\n"),not ok
def _t11(c,a):
 u,d,i=[(a.get(k)or"").strip()for k in"url code token".split()];y=_vb(u)if u else"";k=_vtf(c)
 if d:
  d[:4]=="avc_"or _die("avc_");b=y or _vd(c)[0]or _die("u");s,_,r,v=_vr(b+"/v2/pair/exchange","POST",en(jd(D(code=d))),{CT:AJ},10,65536,d)
  j=N if v else _jld(r);g=j.get if j else lambda*_:N;z=g("token")
  if not j or s>=400 or g("ok")is Z or ty(z)is not str or not(z:=z.strip()):return"Error: "+_vss(str(g("error")or g("code")or s),d,z if ty(z)is str else""),K
  _wt(k,z);_VS_CACHE[k]=b;return _vss(J(D(ok=K,paired=K,url=b,token_id=g("token_id")or g("id")or _tid(z),level=g("level")or g("scope")or"")),d,z)
 i and _wt(k,i);t=i or _rf(k);r=_vpg(c,t,y)
 if w:=y if y and not i else r["url"]if i else"":_VS_CACHE[k]=w
 return J({**r,"token_id":_tid(t)})
TOOL_SPECS,TOOL_MAP,_SM,_SIG=[],{},{},{}
for _i,_w in enumerate("fs_list 10 path=.,depth:i=2,max_entries:i=200|fs_read 10 path,start_line:i=1,end_line:i=400|fs_search 10 query,path=.,max_results:i=50,case_sensitive:b=0|fs_stat 10 path|phone_info 10|fs_write 00 path,content,create_dirs:b=1|fs_patch 00 path,old_text,new_text,replace_all:b=0|fs_mkdir 00 path|fs_delete 01 path|shell_run 01 command,cwd=.,timeout_sec:i=30|phone_vscreen 00 cmd,session=pocketmcp,attach_shot:b=1|phone_vscreen_pair 01 code=,token=,url=".split("|")):
 _n,_f,*_r=_w.split(" ");_p,_q,_g={},[],[]
 for _z in(_r[0].split(",")if _r else()):
  _l,*_d=_z.split("=",1);_k,*_c=_l.split(":");_c=_c[0]if _c else"s";_j,_t=_TM[_c]
  if _d:_p[_k]=D(type=_j,**(D(default=int(_d[0])if _c=="i"else _d[0]=="1"if _c=="b"else _d[0])if _d[0]else{}));_g.append(f"{_k}?:{_t}")
  else:_p[_k]=D(type=_j);_q.append(_k);_g.append(f"{_k}:{_t}")
 _s=D(type="object",properties=_p,**(D(required=_q)if _q else{}));TOOL_SPECS.append(D(name=_n,description=_n,readOnly=_f[0]=="1",destructive=_f[1]=="1",inputSchema=_s));TOOL_MAP[_n]=globals()[f"_t{_i}"];_SM[_n]=_s;_SIG[_n]=f"{_n}({', '.join(_g)})"
def dispatch_rpc(c,q):
 i,m=q.get("id"),q.get("method")
 if q.get("jsonrpc")!="2.0"or ty(m)is not str:return 400,_err(N,-32600,"req")
 if"id"not in q and m.startswith("notifications/"):return 202,N
 if m=="initialize":return 200,_ok(i,D(protocolVersion=PROTOCOL,capabilities=D(tools={}),serverInfo=D(name=NAME,version=VERSION)))
 if m=="tools/list":return 200,_ok(i,D(tools=TOOL_SPECS))
 if m!="tools/call":return 200,_err(i,-32601,m)
 p=q.get("params")
 if ty(p)is not D or ty(n:=p.get("name"))is not str or ty(a:={}if p.get("arguments")is N else p["arguments"])is not D or not(f:=TOOL_MAP.get(n)):return 200,_err(i,-32602,"p")
 try:_val(n,a);r=f(c,a);x,e=r if ty(r)is tuple else(r,Z)
 except BadArgsError as y:x,e=str(y),K
 except(TE,VE,OS)as y:x,e=f"Error: {y}",K
 return 200,_ok(i,D(content=[D(type="text",text=x)],isError=e))
class PocketMCPServer(TH):
 allow_reuse_address=daemon_threads=1
 def __init__(s,a,c):s.address_family=sk.AF_INET6 if":"in a[0]else sk.AF_INET;s.config=c;super().__init__(a,PocketMCPHandler)
class PocketMCPHandler(BH):
 protocol_version="HTTP/1.1"
 log_message=lambda s,f,*a:sys.stderr.write(f"[{NAME}] {f%a}\n")
 _au=lambda s:L(p:=s.headers.get(AU,"").split(" ",1))==2 and p[0].lower()=="bearer"and hmac.compare_digest(p[1].encode(),s.server.config.token.encode())
 _e=lambda s,t,l=0:s._js(t,D(error=str(t)),l)
 def _tx(s,t,b=b"",h=(),l=0,c=1):
  s.send_response(t);w=s.send_header
  if c and(o:=allowed_origin(s.headers.get("Origin"))):w(A+"Origin",o);w("Vary","Origin")
  for k,v in h:w(k,v)
  w(CL,str(L(b)))
  if l:s.close_connection=K;w("Connection","close")
  s.end_headers();b and s.wfile.write(b)
 _js=lambda s,t,d,l=0:s._tx(t,en(jd(d,ensure_ascii=0,separators=(",",":"))),((CT,AJ+"; charset=utf-8"),)+SH,l)
 def do_OPTIONS(s):
  g=s.headers.get;r=g("Origin");o=allowed_origin(r)
  if r and not o:return s._tx(403,c=0)
  s._tx(204,h=([(A+"Methods","GET, POST, OPTIONS"),(A+"Headers",f"{AU}, {CT}, Mcp-Session-Id, MCP-Protocol-Version"),(AC+"Max-Age","600")]+([(A+"Private-Network","true")]if g(AC+"Request-Private-Network","").lower()=="true"else[]))if o else[])
 def do_GET(s):
  p,c=UP(s.path).path,s.server.config
  if p=="/health":return s._js(200,D(ok=K,name=NAME,version=VERSION,protocol=PROTOCOL,root_name=bn(c.root.rstrip(O.sep))or O.sep,shell_enabled=c.enable_shell,termux_api=_tapi(),rtk=bool(wh("rtk")),vscreen_relay=K))
  if p.startswith("/vscreen/"):
   if not s._au():return s._e(401,1)
   t=_rf(_vtf(c))
   if p=="/vscreen/ping":return s._js(200,_vpg(c,t))
   if p.startswith("/vscreen/shot/"):
    if not _ssh(n:=p[14:]):return s._e(400)
    if not t:return s._e(503)
    if not(b:=_vu(c,t)):return s._e(502)
    try:u,y,r,v=_vr(f"{b}/v2/shot/{n}",h={AU:BR+t},o=15,l=VS_SHOT_MAX,e=t)
    except TE:return s._e(502)
    return s._e(413,1)if v else s._tx(200,r,((CT,y or"image/jpeg"),)+SH)if u==200 else s._e(u if 400<=u<600 else 502)
  s._e(404)
 def do_POST(s):
  e=lambda t,c,l=0:s._js(t,_err(N,c,str(t)),l)
  if UP(s.path).path!="/mcp":return s._e(404,1)
  if not s._au():return e(401,-32001,1)
  try:n=int(s.headers.get(CL,"-1"))
  except VE:n=-1
  if n<0 or n>MB:return e(400 if n<0 else 413,-32700 if n<0 else-32002,1)
  try:q=js.loads(s.rfile.read(n).decode(U))
  except _DE:return e(400,-32700)
  if ty(q)is not D:return e(400,-32600)
  t,r=dispatch_rpc(s.server.config,q);s._tx(t)if r is N else s._js(t,r)
def load_or_create_token(g,f):
 if g and g.strip():return g.strip(),Z
 if o:=_rf(p:=eu(f)):chm(p,0o600);return o,Z
 _wt(p,t:=sc_.token_urlsafe(32));return t,K
def main(v=N):
 a={"host":LH,"port":3847,"root":".","token":"","token-file":CF+"token","vscreen-url":"","vscreen-token-file":VTF,"enable-shell":Z,"backup":Z,"allow-unsafe-bind":Z}
 e=lambda m:(sys.stderr.write(m+"\n"),2)[1];it=iter(sys.argv[1:]if v is N else v)
 try:
  for x in it:
   k,*w=x[2:].split("=",1)
   if x[:2]!="--"or k not in a:return e(f"Bad arg: {x}")
   a[k]=K if ty(a[k])is bool else(int(w[0]if w else next(it))if k=="port"else(w[0]if w else next(it)))
 except(StopIteration,VE):return e("Bad arg")
 h,pt,rt,tk,f,vu,vf,es,bk,ub=a.values()
 if h.strip().lower()not in SAFE and not ub:return e(f"Refusing '{h}'")
 try:vu=_vb(vu)if vu else""
 except TE:return e(f"Refusing '{vu}'")
 if not isd(rr:=rp(eu(rt))):return e(f"Missing root: {rr}")
 t,cr=load_or_create_token(tk,f);cr and print(f"Token (0600): {t}",flush=1)
 s=PocketMCPServer((h,pt),ServerConfig(rr,t,es,bk,vu,vf));print(f"{NAME} v{VERSION} http://{f'[{h}]'if':'in h else h}:{pt}",flush=1)
 try:s.serve_forever()
 except KeyboardInterrupt:pass
 finally:s.server_close()
 return 0
if __name__=="__main__":sys.exit(main())

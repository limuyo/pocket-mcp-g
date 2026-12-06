#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
import argparse,hmac,json,os as O,platform,re,secrets,shutil as sh,socket as sk,stat,subprocess as sp,sys,tempfile as tf
from collections import namedtuple
from http.server import BaseHTTPRequestHandler as BH,ThreadingHTTPServer as TH
from urllib.parse import urlparse
op=O.path;rp=op.realpath;jn=op.join;isf=op.isfile;isd=op.isdir;ex=op.exists;isl=op.islink
wh=sh.which;jd=json.dumps;mkd=O.makedirs;chm=O.chmod;unl=O.unlink;fdo=O.fdopen;se=sys.stderr.write
U="utf-8";AC="Access-Control-";A=AC+"Allow-";AO=A+"Origin";CL="Content-Length";B="boolean";I="integer";S="string";T="type";P="properties";R="required";Q="inputSchema";K=True;Z=False
NAME,VERSION,PROTOCOL="pocket-mcp-g","2.0.0","2025-11-25"
MB=MAX_BODY=RF=MAX_READ_FILE=2<<20
RO=MAX_READ_OUT=32<<10;SF=MAX_SEARCH_FILE=512<<10;SO=MAX_SHELL_OUT=64<<10;ML=10_000_000
SKIP={".git","node_modules","__pycache__"};_FS={"follow_symlinks":0}
SAFE={"127.0.0.1","::1","localhost"}
ORIG={"https://gemini.google.com","https://aistudio.google.com"}
LOCAL_ORIGIN_RE=re.compile(r"^http://(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$")
_NE={"path","query","old_text","command"}
_TM={"s":(S,"str"),"i":(I,"int"),"b":(B,"bool")}
_PT={S:str,I:int,B:bool}
_Z=r"(?:\s|$|[;&|])"
BLOCKED_SHELL=[re.compile(p,f)for p,f in(
(r"--no-preserve-root",2),
(r"(?:^|[;&|(`\s])rm\s+(?:-(?:[a-z]+|-[a-z-]+)\s+)*(?:-[a-z]*r[a-z]*|--recursive)(?:\s+-(?:[a-z]+|-[a-z-]+))*\s+(?:/+(?:\*|"+_Z+r")|~(?:/\*|/?"+_Z+r")|\$HOME\b|\$\{HOME\})",2),
(r"\bmkfs(?:\.[a-z0-9_+-]+)?\b",2),(r"\bdd\b[^;&|]*\bif=",2),(r":\(\)\s*\{",0),
(r"\bch(?:mod\b[^;&|]*-[a-zA-Z]*R[^;&|]*\b777\b|own\b[^;&|]*-[a-zA-Z]*R)[^;&|]*\s/+"+_Z,0),
(r">\s*/dev/(?:(?:[shv]|xv)d[a-z]|nvme\d|mmcblk\d|block/)",2))]
class ToolError(Exception):pass
class BadArgsError(ToolError):pass
ServerConfig=namedtuple("C","root token enable_shell backup",defaults=(Z,Z))
def _die(m):raise ToolError(m)
_tapi=lambda:any(wh("termux-"+c)for c in("battery-status","clipboard-get","toast"))
_dec=lambda b:(b or b"").decode(U,"replace")
_cl=lambda v,d,lo,hi:d if v is None else max(lo,min(hi,v))
_j=lambda i,**k:{"jsonrpc":"2.0","id":i,**k}
_ok=lambda i,r:_j(i,result=r)
_err=lambda i,c,m:_j(i,error={"code":c,"message":m})
_sp=lambda c,a,k="path",d=None:resolve_safe_path(c.root,a[k]if d is None else(a.get(k)or d))
def allowed_origin(o):
 if not o:return None
 if o in ORIG:return o
 m=LOCAL_ORIGIN_RE.match(o)
 return o if m and(not m[2]or 1<=int(m[2])<=65535)else None
def _tr(s,lim,sf="\n...[truncated]"):
 b=s.encode(U)
 return s if len(b)<=lim else b[:max(0,lim-len(sf))].decode(U,"ignore")+sf
def _in(rr,c):
 try:return op.commonpath([rr,c])==rr
 except ValueError:return Z
_rl=lambda r,t:op.relpath(t,rp(r)).replace(O.sep,"/")
def resolve_safe_path(root,rel,leaf=0):
 if type(rel)is not str or not rel or"\x00"in rel:_die("bad path")
 if op.isabs(rel)or rel[0]in"/\\"or op.splitdrive(rel)[0]:_die("abs")
 ps=rel.replace("\\","/").split("/")
 if".."in ps:_die("..")
 cl=[p for p in ps if p not in("",".")]
 rr=rp(root);j=jn(rr,*cl)if cl else rr;pr=j
 while not op.lexists(pr)and op.dirname(pr)!=pr:pr=op.dirname(pr)
 if not _in(rr,rp(pr)):_die("symlink")
 t=rp(j)
 if not _in(rr,t):_die("outside")
 if not leaf:return t
 if not cl:return rr,rr
 pa=rp(jn(rr,*cl[:-1]))if len(cl)>1 else rr
 return(t,jn(pa,cl[-1]))if _in(rr,pa)else _die("outside")
def _wr(c,t,s):
 pa=op.dirname(t)
 if not _in(c.root,rp(pa)):_die("outside")
 md,bk=None,0
 if isf(t):
  md=stat.S_IMODE(O.stat(t).st_mode)
  if c.backup:
   bf=t+".bak"
   if isl(bf):_die("symlink")
   sh.copy2(t,bf);bk=1
 fd,tmp=tf.mkstemp(prefix=".p_",dir=pa)
 try:
  with fdo(fd,"wb")as f:f.write(s.encode(U));f.flush();O.fsync(f.fileno())
  if md is not None:chm(tmp,md)
  O.replace(tmp,t)
 except Exception:
  ex(tmp)and unl(tmp);raise
 return bk
def _rd(t,lim):
 (not ex(t)or not isf(t))and _die("not file")
 op.getsize(t)>lim and _die(f">{lim}B")
 with open(t,"rb")as f:b=f.read(lim+1)
 len(b)>lim and _die(f">{lim}B")
 b"\x00"in b and _die("Binary")
 return _dec(b)
_bad=lambda n,w:BadArgsError(f"ERR bad_args({n}): {w}. Expected: {_SIG[n]}")
def _val(n,a):
 sc=_SM[n][Q];pr=sc[P]
 u=sorted(k for k in a if k not in pr)
 if u:raise _bad(n,"unknown arg(s) "+",".join(u))
 ms=[k for k in sc.get(R,())if a.get(k)is None]
 if ms:raise _bad(n,"missing required "+",".join(ms))
 for k,v in a.items():
  if v is None:continue
  tp=pr[k][T]
  if type(v)is not _PT[tp]:raise _bad(n,f"'{k}' must be {tp}")
  if v==""and k in _NE:raise _bad(n,f"'{k}' must not be empty")
def _t0(c,a):
 b=_sp(c,a,"path",".");isd(b)or _die("not dir")
 dep,cap,out=_cl(a.get("depth"),2,1,8),_cl(a.get("max_entries"),200,1,1000),[]
 def wk(cur,lv):
  if lv>dep or len(out)>=cap:return
  try:es=sorted(O.scandir(cur),key=lambda e:(not e.is_dir(**_FS),e.name.lower()))
  except PermissionError:return
  for e in es:
   if e.name in SKIP or not _in(c.root,rp(e.path)):continue
   d=e.is_dir(**_FS);out.append(_rl(c.root,e.path)+("/"if d else""))
   if len(out)>=cap:return
   if d and not e.is_symlink()and lv<dep:wk(e.path,lv+1)
 wk(b,1)
 if len(out)>=cap:out.append(f"...[truncated at {cap}]")
 return"\n".join(out)if out else"(empty)"
def _t1(c,a):
 s=_cl(a.get("start_line"),1,1,ML);e=_cl(a.get("end_line"),min(s+399,ML),1,ML)
 if e<s:raise _bad("fs_read","end_line must be >= start_line")
 ls=_rd(_sp(c,a),RF).splitlines()
 sel=[f"L{i}: {ls[i-1]}"for i in range(s,min(e,len(ls))+1)]
 return _tr("\n".join(sel),RO)if sel else f"(no lines; total {len(ls)} lines)"
def _t2(c,a):
 b=_sp(c,a,"path",".");ex(b)or _die("missing")
 cap,cs=_cl(a.get("max_results"),50,1,500),bool(a.get("case_sensitive",0))
 fl=lambda s:s if cs else s.lower()
 nd,ht=fl(a["query"]),[]
 def add(x):ht.append(x);return len(ht)>=cap
 def sc(fp):
  rf=rp(fp)
  if len(ht)>=cap or not _in(c.root,rf):return
  rl=_rl(c.root,fp)
  if nd in fl(op.basename(fp))and add(f"[name] {rl}"):return
  if not isf(rf):return
  try:
   if op.getsize(rf)>SF:return
   with open(rf,"rb")as f:raw=f.read(SF+1)
  except OSError:return
  if len(raw)>SF or b"\x00"in raw:return
  for i,ln in enumerate(_dec(raw).splitlines(),1):
   if nd in fl(ln)and add(f"[content] {rl}:L{i}: {ln[:240]+('...'if len(ln)>240 else'')}"):return
 if isf(b):sc(b)
 elif isd(b):
  for cur,ds,fs in O.walk(b):
   ds[:]=sorted(d for d in ds if d not in SKIP and _in(c.root,rp(jn(cur,d))))
   for d in ds:
    if len(ht)>=cap or(nd in fl(d)and add(f"[name] {_rl(c.root,jn(cur,d))}/")):break
   for fn in sorted(fs):
    if len(ht)>=cap:break
    sc(jn(cur,fn))
 return _tr("\n".join(ht),RO)if ht else"No matches."
def _t3(c,a):
 t=_sp(c,a);ex(t)or _die("missing")
 k="dir"if isd(t)else"file"if isf(t)else _die("bad type")
 s=O.stat(t);return jd({"path":_rl(c.root,t),T:k,"size":s.st_size,"mtime":round(s.st_mtime,3)})
def _t4(c,_):return jd({"platform":platform.platform(),"storage_free_mb":sh.disk_usage(c.root).free>>20,"tools":{**{k:bool(wh(k))for k in("python3","git","node","rtk")},"termux_api":_tapi()},"shell_enabled":c.enable_shell})
def _t5(c,a):
 t=_sp(c,a);(t==c.root or isd(t))and _die("dir")
 pa=op.dirname(t)
 if not ex(pa):a.get("create_dirs")is Z and _die("no parent");mkd(pa,exist_ok=1)
 elif not isd(pa):_die("not dir")
 return f"Wrote {len(a['content'].encode(U))}B to {_rl(c.root,t)}"+(" (backup created)"if _wr(c,t,a["content"])else"")
def _t6(c,a):
 t=_sp(c,a);o,nw,ra=a["old_text"],a["new_text"],bool(a.get("replace_all",0))
 tx=_rd(t,RF);n=tx.count(o)
 n or _die("missing");n>1 and not ra and _die(f"matched {n} times")
 _wr(c,t,tx.replace(o,nw)if ra else tx.replace(o,nw,1))
 return f"Patched {_rl(c.root,t)} ({n if ra else 1} replacement(s))"
def _t7(c,a):
 t=_sp(c,a);ex(t)and not isd(t)and _die("not dir")
 mkd(t,exist_ok=1);return f"Created {_rl(c.root,t)}"
def _t8(c,a):
 rt,lf=resolve_safe_path(c.root,a["path"],1)
 (rt==c.root or lf==c.root)and _die("root");op.lexists(lf)or _die("missing")
 rl=_rl(c.root,lf)
 if isd(lf)and not isl(lf):O.listdir(lf)and _die("non-empty");O.rmdir(lf);return f"Deleted {rl}/"
 unl(lf);return f"Deleted {rl}"
def _t9(c,a):
 c.enable_shell or _die("--enable-shell");cmd=a["command"]
 any(r.search(cmd)for r in BLOCKED_SHELL)and _die("guard")
 cwd=_sp(c,a,"cwd",".");isd(cwd)or _die("cwd")
 to=_cl(a.get("timeout_sec"),30,1,120)
 try:p=sp.run(cmd,shell=1,cwd=cwd,stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.STDOUT,timeout=to);rc,o=p.returncode,p.stdout;h=f"exit_code: {rc}\n"
 except sp.TimeoutExpired as x:rc,o,h=1,x.output,f"exit_code: -1 (timeout {to}s)\n"
 return h+_tr(_dec(o),SO-len(h)),rc!=0
TOOL_SPECS,TOOL_MAP,_SM,_SIG=[],{},{},{}
for _i,_row in enumerate("fs_list 10 path:s=.,depth:i=2,max_entries:i=200|fs_read 10 path:s,start_line:i=1,end_line:i=400|fs_search 10 query:s,path:s=.,max_results:i=50,case_sensitive:b=0|fs_stat 10 path:s|phone_info 10|fs_write 00 path:s,content:s,create_dirs:b=1|fs_patch 00 path:s,old_text:s,new_text:s,replace_all:b=0|fs_mkdir 00 path:s|fs_delete 01 path:s|shell_run 01 command:s,cwd:s=.,timeout_sec:i=30".split("|")):
 _n,_fl,*_r=_row.split(" ");_pr,_rq,_sg={},[],[]
 for _it in(_r[0].split(",")if _r else()):
  _l,*_df=_it.split("=",1);_k,_tc=_l.split(":");_jt,_st=_TM[_tc]
  if _df:_pr[_k]={T:_jt,"default":int(_df[0])if _tc=="i"else _df[0]=="1"if _tc=="b"else _df[0]};_sg.append(f"{_k}?:{_st}")
  else:_pr[_k]={T:_jt};_rq.append(_k);_sg.append(f"{_k}:{_st}")
 _sc={T:"object",P:_pr}
 if _rq:_sc[R]=_rq
 _s={"name":_n,"description":_n,"readOnly":_fl[0]=="1","destructive":_fl[1]=="1",Q:_sc}
 TOOL_SPECS.append(_s);TOOL_MAP[_n]=(_t0,_t1,_t2,_t3,_t4,_t5,_t6,_t7,_t8,_t9)[_i];_SM[_n]=_s;_SIG[_n]=f"{_n}({', '.join(_sg)})"
def dispatch_rpc(c,req):
 i,m=req.get("id"),req.get("method")
 if req.get("jsonrpc")!="2.0"or type(m)is not str:return 400,_err(None,-32600,"bad req")
 if"id"not in req and m.startswith("notifications/"):return 202,None
 if m=="initialize":return 200,_ok(i,{"protocolVersion":PROTOCOL,"capabilities":{"tools":{}},"serverInfo":{"name":NAME,"version":VERSION}})
 if m=="tools/list":return 200,_ok(i,{"tools":TOOL_SPECS})
 if m!="tools/call":return 200,_err(i,-32601,m)
 e2=lambda s:(200,_err(i,-32602,s))
 p=req.get("params")
 if type(p)is not dict or type(p.get("name"))is not str:return e2("params")
 a={}if p.get("arguments")is None else p["arguments"]
 if type(a)is not dict:return e2("args")
 fn=TOOL_MAP.get(p["name"])
 if not fn:return e2(p["name"])
 try:_val(p["name"],a);r=fn(c,a);tx,ie=r if type(r)is tuple else(r,Z)
 except BadArgsError as x:tx,ie=str(x),K
 except(ToolError,ValueError,OSError)as x:tx,ie=f"Error: {x}",K
 return 200,_ok(i,{"content":[{T:"text","text":tx}],"isError":ie})
class PocketMCPServer(TH):
 allow_reuse_address=daemon_threads=1
 def __init__(s,addr,cfg):s.address_family=sk.AF_INET6 if":"in addr[0]else sk.AF_INET;s.config=cfg;super().__init__(addr,PocketMCPHandler)
class PocketMCPHandler(BH):
 protocol_version="HTTP/1.1"
 def log_message(s,f,*a):se(f"[{NAME}] {f%a}\n")
 def _tx(s,st,b=b"",hs=(),cl=0,cors=1):
  s.send_response(st);h=s.send_header
  if cors:
   o=allowed_origin(s.headers.get("Origin"))
   if o:h(AO,o);h("Vary","Origin")
  for k,v in hs:h(k,v)
  h(CL,str(len(b)))
  if cl:s.close_connection=K;h("Connection","close")
  s.end_headers();b and s.wfile.write(b)
 def _js(s,st,d,cl=0):s._tx(st,jd(d,ensure_ascii=0,separators=(",",":")).encode(U),(("Content-Type","application/json; charset=utf-8"),("Cache-Control","no-store"),("X-Content-Type-Options","nosniff")),cl)
 def do_OPTIONS(s):
  g=s.headers.get;ro=g("Origin");oo=allowed_origin(ro)
  if ro and not oo:return s._tx(403,cors=0)
  hs=[(A+"Methods","GET, POST, OPTIONS"),(A+"Headers","Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version"),(AC+"Max-Age","600")]if oo else[]
  if oo and g(AC+"Request-Private-Network","").lower()=="true":hs.append((A+"Private-Network","true"))
  s._tx(204,hs=hs)
 def do_GET(s):
  if urlparse(s.path).path!="/health":return s._js(404,{"error":"404"})
  c=s.server.config;s._js(200,{"ok":K,"name":NAME,"version":VERSION,"protocol":PROTOCOL,"root_name":op.basename(c.root.rstrip(O.sep))or O.sep,"shell_enabled":c.enable_shell,"termux_api":_tapi(),"rtk":bool(wh("rtk"))})
 def do_POST(s):
  g=s.headers.get;c=s.server.config
  if urlparse(s.path).path!="/mcp":return s._js(404,{"error":"404"},1)
  ap=g("Authorization","").split(" ",1)
  if not(len(ap)==2 and ap[0].lower()=="bearer"and hmac.compare_digest(ap[1].encode(),c.token.encode())):return s._js(401,_err(None,-32001,"401"),1)
  try:n=int(g(CL,"-1"))
  except ValueError:n=-1
  if n<0:return s._js(400,_err(None,-32700,CL),1)
  if n>MB:return s._js(413,_err(None,-32002,"413"),1)
  try:req=json.loads(s.rfile.read(n).decode(U))
  except(UnicodeDecodeError,json.JSONDecodeError):return s._js(400,_err(None,-32700,"parse"))
  if type(req)is not dict:return s._js(400,_err(None,-32600,"req"))
  st,res=dispatch_rpc(c,req);s._tx(st)if res is None else s._js(st,res)
def load_or_create_token(targ,tfile):
 if targ and targ.strip():return targ.strip(),Z
 p,nf=op.expanduser(tfile),getattr(O,"O_NOFOLLOW",0)
 if op.lexists(p):
  if isl(p):raise OSError("symlink")
  with fdo(O.open(p,O.O_RDONLY|nf),"r",encoding=U)as f:old=f.read().strip()
  if old:chm(p,0o600);return old,Z
 op.dirname(p)and mkd(op.dirname(p),mode=0o700,exist_ok=1)
 tok=secrets.token_urlsafe(32)
 with fdo(O.open(p,O.O_WRONLY|O.O_CREAT|O.O_TRUNC|nf,0o600),"w",encoding=U)as f:f.write(tok+"\n")
 chm(p,0o600);return tok,K
def main(argv=None):
 ap=argparse.ArgumentParser()
 for x in"--host=127.0.0.1 --port:i=3847 --root=. --token --token-file=~/.config/pocket-mcp-g/token --enable-shell! --backup! --allow-unsafe-bind!".split():
  if x[-1]=="!":ap.add_argument(x[:-1],action="store_true")
  elif"="in x:k,v=x.split("=",1);ap.add_argument(k[:-2],type=int,default=int(v))if k.endswith(":i")else ap.add_argument(k,default=v)
  else:ap.add_argument(x)
 a=ap.parse_args(argv)
 if a.host.strip().lower()not in SAFE and not a.allow_unsafe_bind:se(f"Refusing '{a.host}'\n");return 2
 rr=rp(op.expanduser(a.root))
 if not isd(rr):se(f"Missing root: {rr}\n");return 2
 tok,cr=load_or_create_token(a.token,a.token_file)
 cr and print(f"Token (0600): {tok}",flush=1)
 srv=PocketMCPServer((a.host,a.port),ServerConfig(rr,tok,a.enable_shell,a.backup))
 print(f"{NAME} v{VERSION} http://{f'[{a.host}]'if':'in a.host else a.host}:{a.port}",flush=1)
 try:srv.serve_forever()
 except KeyboardInterrupt:pass
 finally:srv.server_close()
 return 0
if __name__=="__main__":sys.exit(main())

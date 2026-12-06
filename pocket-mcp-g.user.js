// ==UserScript==
// @name PocketMCP-G v2
// @version 2.0.0
// @license MIT
// @match https://gemini.google.com/*
// @match https://aistudio.google.com/*
// @grant GM_xmlhttpRequest
// @grant GM_getValue
// @grant GM_setValue
// @connect 127.0.0.1
// @connect localhost
// @run-at document-idle
// @noframes
// ==/UserScript==
(()=>{'use strict';
const PROTOCOL='2025-11-25',DU='http://127.0.0.1:3847',K='pmcp_v2',O=Object,E=O.entries,J=JSON.stringify,P=JSON.parse,S=x=>''+(x??''),A=Array.isArray;
const cl=(n,a,b)=>n<a?a:n>b?b:n,ok=output=>({status:'ok',output}),er=output=>({status:'error',output});
const fb=b=>b<1024?b+' B':b<1<<20?(b/1024).toFixed(1)+' KB':(b/(1<<20)).toFixed(2)+' MB';
const TOOL_DEF=O.freeze(O.fromEntries('fs_list;r;path?,depth:i?,max_entries:i?|fs_read;r;path,start_line:i?,end_line:i?|fs_search;r;query,path?,max_results:i?,case_sensitive:b?|fs_stat;r;path|fs_write;w;path,content,create_dirs:b?|fs_patch;w;path,old_text,new_text,replace_all:b?|fs_mkdir;w;path|fs_delete;d;path|phone_info;rt;|shell_run;dt;command,cwd?,timeout_sec:i?'.split('|').map(x=>{const[n,f,ps]=x.split(';'),params={};ps&&ps.split(',').map(p=>{const q=p.endsWith('?')?'?':'',[k,t='s']=(q?p.slice(0,-1):p).split(':');params[k]={i:'int',b:'bool',s:'str'}[t]+q;});return[n,{tier:{r:'readOnly',w:'write',d:'destructive'}[f[0]],termux:f[1]==='t',params}];})));
const sig=t=>TOOL_DEF[t]?`${t}(${E(TOOL_DEF[t].params).map(x=>x.join(':')).join(',')})`:'';
const validateArgs=(t,a={})=>{
const d=TOOL_DEF[t],no=(r,e=sig(t))=>({ok:false,error:`ERR bad_args(${t}): ${r}. Expected: ${e}`});
if(!d)return no('unknown tool',O.keys(TOOL_DEF));
if(!a||typeof a!=='object'||A(a))return no('args must be object');
for(const k in a)if(!(k in d.params))return no(`unknown param '${k}'`);
for(const[k,sp]of E(d.params)){
const o=sp.endsWith('?'),v=a[k],c=sp[0];
if(v===undefined){if(!o)return no(`missing '${k}'`);continue;}
if(c==='s'&&(typeof v!=='string'||(!o&&k!=='content'&&k!=='new_text'&&!v)))return no(`'${k}' must be str`);
if(c==='i'&&(typeof v!=='number'||!Number.isInteger(v)))return no(`'${k}' must be int`);
if(c==='b'&&typeof v!=='boolean')return no(`'${k}' must be bool`);
}
if(t==='fs_read'&&(a.start_line<1||a.end_line<(a.start_line??1)))return no(a.start_line<1?'start_line<1':'end_line < start_line');
return{ok:true,args:a};
};
const normalizeRelPath=r=>{const s=S(r).replace(/\\/g,'/').trim();if(/\0|^\/|^[a-zA-Z]:/.test(s))throw Error('path');const o=[];for(const p of s.split('/')){if(p==='..')throw Error('path');p&&p!=='.'&&o.push(p);}return o.join('/');};
const classifyTool=t=>TOOL_DEF[t]?.tier??'destructive',shouldAutoRun=(t,c={})=>classifyTool(t)==='readOnly'&&!!c.autoRead;
const parseToolCalls=(t,seen)=>{
const re=/<pocket_mcp_call>([\s\S]*?)<\/pocket_mcp_call>/g,loc=new Set(),out=[],tk=k=>loc.has(k)||seen?.has(k)?0:(loc.add(k),seen?.add(k),1),bad=(i,r,e)=>tk('b:'+r)&&out.push({id:'bad_'+i,tool:'unknown',args:{},parseError:e,raw:r});
for(let m,i=0;(m=re.exec(S(t)));){const r=m[1].trim();i++;let o;try{o=P(r);}catch(e){bad(i,r,e.message);continue;}if(!o||typeof o!=='object'||A(o)){bad(i,r,'obj');continue;}const id=S(o.id).trim(),tool=S(o.tool).trim();if(/^example_/i.test(id))continue;!id||!tool?bad(i,r,'id/tool'):tk(id)&&out.push({id,tool,args:o.args??{}});}
return out;
};
const esc=s=>S(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formatToolResults=xs=>(xs||[]).map(r=>{let b=S(r.output??r.text??r.error);return`<pocket_mcp_result id="${esc(r.id).replace(/\s+/g,' ')}" tool="${esc(r.tool).replace(/\s+/g,' ')}" status="${r.status==='ok'?'ok':'error'}">\n${b.length>24e3?b.slice(0,24e3)+'\n...[truncated]':b}\n</pocket_mcp_result>`;}).join('\n');
const buildPrompt=(m='browser',v='B',c='')=>{
const ns=O.keys(TOOL_DEF).filter(k=>m==='termux'||!TOOL_DEF[k].termux),ex='<pocket_mcp_call>{"id":"example_1","tool":"t","args":{}}</pocket_mcp_call>',u=S(v||'B').toUpperCase();
let o;
if(u==='C')o=`${ex} Tools:${ns} Wait.`;
else if(u==='A')o=`PocketMCP-G ${PROTOCOL}. JSON in tags:\n${ex}\nRules: unique id (not example_*); snake_case & strict types; relative paths; fs_read 400 lines; writes need approval; wait <pocket_mcp_result>.\nTools:\n${ns.map(sig).join('\n')}`;
else{const g=new Map();ns.map(n=>{const p=E(TOOL_DEF[n].params).map(([k,t])=>t.endsWith('?')?k+'?':k)+'';(g.get(p)||g.set(p,[]).get(p)).push(n);});o=`${ex}\n${[...g].map(([p,x])=>`${x.join('|')}(${p})`).join(' ')}\nWait <pocket_mcp_result>.`;}
return(c=S(c).trim())?o+'\n'+c:o;
};
const buildRemind=()=>'Use <pocket_mcp_call>{"id":"example_1","tool":"t","args":{}}</pocket_mcp_call> (new id, wait result).';

const createBrowserFs=(gR0,opts={})=>{
const gR=async()=>{const r=typeof gR0==='function'?await gR0():gR0;if(!r)throw Error('no folder');return r;};
const gD=async(r,ps,c=false)=>{for(const p of ps)r=await r.getDirectoryHandle(p,{create:c});return r;};
const gS=(r,c)=>c?gD(r,c.split('/')):r;
const it=async d=>{const a=[];for await(const[n,h]of d.entries())a.push({n,k:h.kind,h});return a.sort((x,y)=>x.k===y.k?x.n.localeCompare(y.n):x.k[0]==='d'?-1:1);};
const fh=async(r,c,cd=false,cf=false)=>{const ps=c.split('/'),n=ps.pop();return(await gD(r,ps,cd)).getFileHandle(n,{create:cf});};
const resE=async(r,c)=>{if(!c)return{k:'directory',h:r};const ps=c.split('/'),n=ps.pop(),p=await gD(r,ps);try{return{k:'file',h:await p.getFileHandle(n),p,n};}catch{return{k:'directory',h:await p.getDirectoryHandle(n),p,n};}};
const wr=async(f,t)=>{const w=await f.createWritable();try{await w.write(t);}finally{await w.close();}};
const wk=async(d,pre,dp,k,fn)=>{if(k<=dp)for(const x of await it(d)){const rl=pre?pre+'/'+x.n:x.n;if(await fn(x,rl)===false||(x.k[0]==='d'&&k<dp&&await wk(x.h,rl,dp,k+1,fn)===false))return false;}};
return{
listDir:async(rel='')=>{const c=normalizeRelPath(rel),o=[];for(const x of await it(await gS(await gR(),c)))o.push({name:x.n,kind:x.k,size:x.k[0]==='f'?(await x.h.getFile().catch(()=>({size:0}))).size:0,path:c?c+'/'+x.n:x.n});return o;},
call:async(t,raw)=>{
const v=validateArgs(t,raw);if(!v.ok)return er(v.error);
if(TOOL_DEF[t].termux)return er('ERR termux_only');
if((typeof opts.isReadOnly==='function'?opts.isReadOnly():opts.readOnly)&&TOOL_DEF[t].tier!=='readOnly')return er('ERR read_only');
const a=v.args;
try{
const r=await gR(),c=normalizeRelPath(a.path);
if(t==='fs_list'){const mx=cl(a.max_entries??200,1,2e3),ls=[];let tr=0;await wk(await gS(r,c),c,cl(a.depth??2,0,10),1,async(x,rl)=>ls.length>=mx?(tr=1,false):ls.push(x.k[0]==='d'?`[dir] ${rl}/`:`[file] ${rl} (${fb((await x.h.getFile()).size)})`));return ok(`# ${c||'/'} (${ls.length}${tr?', truncated':''})\n${ls.join('\n')||'(empty)'}`);}
if(t==='fs_search'){const mx=cl(a.max_results??50,1,500),cs=!!a.case_sensitive,q=cs?a.query:a.query.toLowerCase(),hs=[];await wk(await gS(r,c),c,20,1,async(x,rl)=>{if(x.k[0]==='f'){const f=await x.h.getFile();if(f.size<=1048576)(await f.text()).split(/\r?\n/).some((l,i)=>(cs?l:l.toLowerCase()).includes(q)&&hs.push(`${rl}:${i+1}: ${l.slice(0,200)}`)>=mx);}return hs.length<mx;});return ok(hs.join('\n')||'(no matches)');}
if(t==='fs_stat'){const e=await resE(r,c);if(e.k[0]==='d')return ok(J({path:c||'.',kind:'directory',entries:(await it(e.h)).length}));const f=await e.h.getFile();return ok(J({path:c,kind:'file',size:f.size,modified:f.lastModified?new Date(f.lastModified).toISOString():null}));}
if(!c)return er('ERR path');
if(t==='fs_read'){const s=a.start_line??1,e=a.end_line??s+399;if(s<1||e<s)return er('ERR end_line < start_line');const f=await(await fh(r,c)).getFile();if(f.size>2097152)return er('ERR too_large');const x=await f.text(),all=x?x.split(/\r?\n/):[],ei=Math.min(all.length,e);return ok(`# ${c} (${all.length?s+'-'+ei:'0-0'}/${all.length})\n${all.slice(s-1,ei).map((l,i)=>`${s+i}: ${l}`).join('\n')}`);}
if(t==='fs_write')return await wr(await fh(r,c,a.create_dirs!==false,true),a.content),ok('OK '+c);
if(t==='fs_patch'){const f=await fh(r,c),o=await(await f.getFile()).text(),n=o.split(a.old_text).length-1;if(!n)return er('ERR not found');if(n>1&&!a.replace_all)return er(`ERR matched ${n} times`);const i=o.indexOf(a.old_text);return await wr(f,a.replace_all?o.split(a.old_text).join(a.new_text):o.slice(0,i)+a.new_text+o.slice(i+a.old_text.length)),ok('OK '+c);}
if(t==='fs_mkdir')return await gD(r,c.split('/'),true),ok('OK '+c);
const e=await resE(r,c);if(e.k[0]==='d')for await(const _ of e.h.entries())return er('ERR not empty');return await e.p.removeEntry(e.n),ok('OK '+c);
}catch(e){return er('ERR '+(e?.message||e));}
}};
};

const gm=o=>new Promise((z,j)=>GM_xmlhttpRequest({...o,data:o.body,onload:r=>z({status:r.status,text:r.responseText||'',headers:r.responseHeaders||''}),onerror:()=>j(Error('Net')),ontimeout:()=>j(Error('Timeout'))}));
const createTermux=(gc0,req=gm)=>{
let sid='',id=0;
const gc=()=>(typeof gc0==='function'?gc0():gc0)||{},normalizeBase=u=>S(u||DU).trim().replace(/\/+$/,'').replace(/\/mcp$/i,'')||DU,calcTimeout=(t,a={})=>t==='shell_run'?(cl(a.timeout_sec||30,1,120)+15)*1e3:3e4;
const rpc=(b,c,method,params,timeout,ni)=>req({method:'POST',url:b+'/mcp',timeout,body:J(ni?{jsonrpc:'2.0',method}:{jsonrpc:'2.0',id:++id,method,params}),headers:O.assign({'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':PROTOCOL},c.token?{Authorization:'Bearer '+c.token}:0,sid&&method!=='initialize'?{'Mcp-Session-Id':sid}:0)});
const init=async(c,b)=>{const r=await rpc(b,c,'initialize',{protocolVersion:PROTOCOL,capabilities:{},clientInfo:{name:'PocketMCP-G',version:'2.0.0'}},1e4);if(r.status<200||r.status>299)throw Error('HTTP '+r.status);sid=S(r.headers).match(/^mcp-session-id\s*:\s*(.+)$/im)?.[1]?.trim()||r.headers?.['mcp-session-id']||sid;await rpc(b,c,'notifications/initialized',0,5e3,1).catch(()=>{});};
return{normalizeBase,calcTimeout,reset:()=>{sid='';},
health:async()=>{const r=await req({method:'GET',url:normalizeBase(gc().termuxUrl)+'/health',headers:{Accept:'application/json'},timeout:5e3});if(r.status<200||r.status>299)throw Error('HTTP '+r.status);return r.text?P(r.text):{ok:true};},
call:async(t,raw)=>{
const v=validateArgs(t,raw);if(!v.ok)return er(v.error);
const c=gc();if(c.readOnly&&TOOL_DEF[t].tier!=='readOnly')return er('ERR read_only');
const b=normalizeBase(c.termuxUrl),go=()=>rpc(b,c,'tools/call',{name:t,arguments:v.args},calcTimeout(t,v.args));
try{if(!sid)await init(c,b);let r=await go();if(r.status===400||r.status===404){sid='';await init(c,b);r=await go();}if(r.status<200||r.status>299)return er('ERR HTTP '+r.status);const s=S(r.text).trim(),d=s?P(s[0]==='{'?s:s.split(/\r?\n/).filter(l=>l.startsWith('data:')).pop().slice(5)):0;if(d?.error)return er('ERR '+d.error.message);const rs=d?.result,x=A(rs?.content)?rs.content.map(i=>i?.type==='text'?i.text:J(i)).join('\n'):J(rs??'');return rs?.isError?er(x):ok(x);}catch(e){return er('ERR '+(e?.message||e));}
}};
};

if(typeof window==='undefined'||globalThis.__POCKET_MCP_EXPORT__===true)return void(globalThis.__POCKET_MCP_V2__={PROTOCOL,TOOL_DEF,validateArgs,normalizeRelPath,classifyTool,shouldAutoRun,parseToolCalls,formatToolResults,buildPrompt,buildRemind,createBrowserFs,createTermux});

let tt,rH=0,pm='idle',tOk=0,cwd='',ls=[],cnt=[0,0],fq='',pv=0,op=0,so=0,logs=[],act=0,tT=0,dg=0,url=location.href,hyd=1,hT=0,sT=0,wB=0;
const setHtml=(e,h)=>{if(tt===undefined)try{tt=window.trustedTypes?.createPolicy('pocket-mcp-g',{createHTML:x=>x})||null;}catch{tt=null;}e.innerHTML = tt?tt.createHTML(h):h;};
const D=document,qA=s=>[...D.querySelectorAll(s)],hasP=()=>typeof showDirectoryPicker==='function',seen=new Set(),aq=[];
const cfg=O.assign({mode:hasP()?'browser':'termux',readOnly:0,autoRead:1,autoInsert:1,autoSend:0,variant:'B',termuxUrl:DU,token:'',custom:'',fx:null,fy:null},(()=>{try{return P(GM_getValue(K,'{}'));}catch{return{};}})());
const sv=()=>{try{GM_setValue(K,J(cfg));}catch{}},bp=()=>buildPrompt(cfg.mode,cfg.variant,cfg.custom);
const idb=(m,f)=>new Promise(z=>{try{const q=indexedDB.open(K,1);q.onupgradeneeded=()=>q.result.createObjectStore('h');q.onerror=()=>z(0);q.onsuccess=()=>{const d=q.result,x=d.transaction('h',m),r=f(x.objectStore('h'));x.oncomplete=()=>{d.close();z(r?.result??1);};x.onerror=()=>{d.close();z(0);};};}catch{z(0);}});
const bfs=createBrowserFs(()=>pm==='granted'?rH:0,{isReadOnly:()=>cfg.readOnly}),tmx=createTermux(()=>cfg);
const addL=(tool,s,d)=>{logs.unshift({t:new Date().toLocaleTimeString(),tool,s,d:S(d).slice(0,48)});logs.length=Math.min(logs.length,20);};
const Q=[['📋 盘点整理','列出根目录并整理。'],['🔍 搜内容','搜索：'],['📝 新建笔记','在 notes/ 建笔记。'],['📦 找大文件','找最大10个文件。'],['🔔 提醒格式',0]];
const CN={fs_list:'列',fs_read:'读',fs_search:'搜',fs_stat:'属性',fs_write:'写',fs_patch:'改',fs_mkdir:'建',fs_delete:'删',phone_info:'设备',shell_run:'运行'};

const CSS=`:host{--b:#f6f8fc;--s:#fff;--z:#ecf0f8;--t:#181c24;--m:#5a6477;--a:#3367d6;--at:#fff;--bd:#0002;--sa:env(safe-area-inset-bottom,0px);font:14px/1.4 system-ui;color:var(--t)}
@media(prefers-color-scheme:dark){:host{--b:#12151c;--s:#1b1f29;--z:#252b38;--t:#e8edf5;--m:#9aa4b8;--a:#8ab4f8;--at:#0d1a30;--bd:#fff2}}
*{box-sizing:border-box}button,input,textarea{font:inherit;color:inherit;border:0;background:0}button{cursor:pointer}
#fab,#ov,#ap,#ts{position:fixed;z-index:999999}#bg,#ov,#ap,#ts{display:none}.on{display:block!important}#ov.on{display:flex!important}
.f{display:flex;align-items:center;gap:6px}.g{flex:1}.e{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.m{font-size:12px;color:var(--m)}.p{border-radius:999px}.h{min-height:44px}.w{width:100%}
#fab{right:14px;bottom:calc(86px + var(--sa));padding:0 14px;background:var(--s);border:1px solid var(--bd);box-shadow:0 4px 14px #0003;touch-action:none}
.d{width:9px;height:9px;background:var(--m)}.ok{background:#188038}.wn{background:#c97a00}#bg{padding:0 6px;background:#c5221f;color:#fff;font:700 11px/18px inherit}
#ov{inset:0;background:#0006;align-items:flex-end;justify-content:center}#sh{width:min(100%,460px);max-height:86vh;background:var(--b);border-radius:22px 22px 0 0;display:flex;flex-direction:column;padding-bottom:calc(12px + var(--sa))}
@media(min-width:720px){#ov{align-items:center;justify-content:flex-end;padding:16px}#sh{border-radius:22px}}
.sc{overflow:auto;padding:6px 12px;display:flex;flex-direction:column;gap:8px}.cd{background:var(--s);border:1px solid var(--bd);border-radius:16px;padding:12px}
.rw{display:flex;gap:6px;overflow:auto;scrollbar-width:none}.pl{flex:0 0 auto;min-height:38px;padding:0 12px;background:var(--s);border:1px solid var(--bd);font-size:12.5px;white-space:nowrap}
.pr{background:var(--a);color:var(--at);font-weight:600}.z{background:var(--z);border:1px solid var(--bd)}.lk{color:var(--a);font-size:12px}
.tg{font:600 11px/1 inherit;padding:4px 8px;background:#3367d622;color:var(--a)}.tg.ok,.dp{background:#18803824;color:#279447}.tg.er,.dm{background:#c5221f24;color:#e0524f}.dm,.dp{display:block}
.ip{width:100%;min-height:40px;padding:6px 10px;border-radius:12px;background:var(--z);border:1px solid var(--bd);margin:0 0 6px}
.bx{margin-top:6px;padding:7px;border-radius:10px;background:var(--z);font:11.5px/1.4 monospace;max-height:130px;overflow:auto;white-space:pre-wrap;word-break:break-word}
#ap,#ts{left:50%;transform:translateX(-50%)}#ap{bottom:calc(12px + var(--sa));width:min(94vw,440px);background:var(--s);border:2px solid var(--a);border-radius:20px;padding:12px}#ap.dn{border-color:#c5221f}#ap.dn .ys{background:#c5221f;color:#fff}
#ts{bottom:calc(140px + var(--sa));background:var(--t);color:var(--b);padding:6px 14px;font-size:12px}`;

const sr=D.documentElement.appendChild(O.assign(D.createElement('div'),{id:'pmcp-root'})).attachShadow({mode:'open'});
sr.appendChild(O.assign(D.createElement('style'),{textContent:CSS}));
setHtml(sr.appendChild(D.createElement('div')),'<button class="f h p" id="fab">📂<i class="d p" id="dt"></i><b class="p" id="bg">0</b></button><div id="ov"><div id="sh"></div></div><div id="ap"></div><div class="p" id="ts"></div>');
const $=i=>sr.getElementById(i),tip=m=>{const t=$('ts');t.textContent=m;t.classList.add('on');clearTimeout(tT);tT=setTimeout(()=>t.classList.remove('on'),2e3);};
const SS='button[aria-label*="Send" i],button[aria-label*="发送" i],button[aria-label*="Run" i],button.send-button',STOP_S='button[aria-label*="Stop" i],button[aria-label*="停止" i],mat-icon[fonticon="stop"]';
const ins=(t,ap,pr,au)=>{const el=qA('rich-textarea [contenteditable],div.ql-editor,textarea,[contenteditable][role=textbox]').find(e=>e.offsetParent);if(!el)return tip('未找到输入框'),0;const ta=el.tagName==='TEXTAREA',cur=(ta?el.value:el.textContent||'').trim(),nx=(ap||(pr&&cur))&&cur?cur+(ap?' ':'\n\n')+t:t;el.focus();ta?O.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,nx):(el.textContent=nx);el.dispatchEvent(new Event('input',{bubbles:true}));au&&!(pr&&cur)?setTimeout(()=>qA(SS).find(b=>!b.disabled&&b.offsetParent)?.click(),180):pr&&cur&&tip('保留草稿已追加');return 1;};
const ref=async(p=cwd)=>{cwd=p;pv=0;if(cfg.mode!=='browser'||pm!=='granted'||!rH)return ls=[],ren();try{ls=await bfs.listDir(cwd);!cwd&&(cnt=[ls.filter(x=>x.kind[0]==='d').length,ls.filter(x=>x.kind[0]==='f').length]);}catch(e){ls=[];tip(e.message);}ren();};
const pick=async()=>{if(!hasP())return cfg.mode='termux',sv(),so=1,ren();try{rH=await showDirectoryPicker({mode:cfg.readOnly?'read':'readwrite'});pm='granted';await idb('readwrite',s=>s.put(rH,'r'));await ref('');tip('已挂载 '+rH.name);}catch(e){e?.name!=='AbortError'&&tip(e.message);}};
const rst=async()=>{if(!rH)return pick();try{pm=(await rH.requestPermission({mode:cfg.readOnly?'read':'readwrite'}))==='granted'?'granted':'prompt';pm==='granted'?await ref(''):ren();}catch{pick();}};
const ping=async()=>{try{await tmx.health();tOk=1;tip('Termux 在线');}catch(e){tOk=0;tip(e.message);}ren();};
const sf=()=>{const on=cfg.mode==='browser'?pm==='granted':tOk,n=aq.length+(act?1:0);$('dt').className='d p '+(on?'ok':cfg.mode==='browser'&&pm==='prompt'?'wn':'');$('bg').textContent=n;$('bg').className='p'+(n?' on':'');};

const renA=()=>{const el=$('ap');if(!act)return el.className='',setHtml(el,''),sf();const c=act.c,dn=classifyTool(c.tool)==='destructive',a=c.args||{};el.className='on'+(dn?' dn':'');const df=c.tool==='fs_patch'?`<div class="bx"><span class="dm">- ${esc(S(a.old_text).slice(0,200))}</span><span class="dp">+ ${esc(S(a.new_text).slice(0,200))}</span></div>`:c.tool==='fs_write'?`<div class="bx">${esc(S(a.content).slice(0,200))}</div>`:c.tool==='shell_run'?`<div class="bx">$ ${esc(a.command)}</div>`:'';setHtml(el,`<div class="f"><b class="e">${esc((CN[c.tool]||c.tool)+' '+S(a.path||a.command||a.query).slice(0,32))}</b><span class="tg p ${dn?'er':''}">${dn?'危险':'待审'}${aq.length?' +'+aq.length:''}</span></div>${df}<div class="f" style="margin-top:8px"><button class="h p z g" data-x="0">拒绝</button><button class="h p pr g ys" data-x="1">${dn?'确认':'允许'}</button></div>`);sf();};
$('ap').onclick=e=>{const b=e.target.closest('[data-x]');b&&resA(b.dataset.x==='1');};

const bt=(k,t,c='lk')=>`<button class="${c}" data-k="${k}">${t}</button>`;
function ren(){
sf();$('ov').className=op?'on':'';if(!op)return;
const B=cfg.mode==='browser',on=B?pm==='granted':tOk,cs=cwd?cwd.split('/'):[],sh=fq?ls.filter(x=>x.name.toLowerCase().includes(fq.toLowerCase())):ls;
const hn=B?(rH?.name||'未选文件夹'):tmx.normalizeBase(cfg.termuxUrl).replace(/^https?:\/\//,'');
const hs=B?(on?`${cnt[0]} 文件夹 · ${cnt[1]} 文件`:pm==='prompt'?'轻点恢复授权':hasP()?'免 root 直连':'不支持，切 Termux'):(tOk?'在线':'点 ⚙ 配置');
const pri=B?(on?'⚡ 开始让 Gemini 管理':pm==='prompt'?'🔓 一键恢复授权':hasP()?'📂 选择手机文件夹':'⚡ 切 Termux'):(tOk?'⚡ 开始让 Gemini 管理':'🔌 测试连接');
const bH=B&&on?`<div class="cd"><div class="f m" style="flex-wrap:wrap"><button class="lk" data-b="">根目录</button>${cs.map((c,i)=>`/<button class="lk" data-b="${esc(cs.slice(0,i+1).join('/'))}">${esc(c)}</button>`).join('')}<i class="g"></i>${bt('r','↻')}</div>${ls.length>6?`<input class="ip" id="fq" placeholder="筛选..." value="${esc(fq)}">`:''}<div style="max-height:210px;overflow:auto">${sh.map(x=>`<div class="f h"><button class="f g" style="min-width:0" data-o="${esc(x.path)}" data-d="${x.kind[0]==='d'?1:0}">${x.kind[0]==='d'?'📁':'📄'}<span class="e">${esc(x.name)}</span><span class="m">${x.kind[0]==='f'?fb(x.size):''}</span></button><button class="p z lk" style="min-width:34px;height:34px" data-a="${esc(x.path)}">@</button></div>`).join('')||'<div class="m">空</div>'}</div>${pv?`<div class="bx"><div class="f"><b>${esc(pv.p)}</b><i class="g"></i>${bt('c','收起')}</div>${esc(pv.t)}</div>`:''}</div>`:'';
const sw=(k,l)=>`<label class="f" style="justify-content:space-between;min-height:36px">${l}<input type="checkbox" data-c="${k}" ${cfg[k]?'checked':''}></label>`;
const sH=so?`<div class="cd"><div class="f"><button class="pl p g ${B?'pr':'z'}" data-m="browser">本机</button><button class="pl p g ${!B?'pr':'z'}" data-m="termux">Termux</button></div>${sw('readOnly','只读保护')}${sw('autoRead','自动运行只读')}${sw('autoInsert','自动插入结果')}${sw('autoSend','自动发送')}<div class="f">${[['B','B 精简'],['C','C 极简'],['A','A 完整']].map(([v,l])=>`<button class="pl p g ${cfg.variant===v?'pr':'z'}" data-v="${v}">${l}</button>`).join('')}</div><details ${!B?'open':''}><summary>Termux</summary><input class="ip" data-f="termuxUrl" value="${esc(cfg.termuxUrl)}"><input class="ip" data-f="token" type="password" value="${esc(cfg.token)}" placeholder="Token">${bt('t','测试连接','pl p w')}</details><textarea class="ip" data-f="custom" rows="2" placeholder="自定义指令">${esc(cfg.custom)}</textarea><div class="f"><span class="m g">日志 ${logs.length}/20</span>${bt('y','复制 JSON')}${bt('d','清空')}</div><div class="bx">${logs.map(l=>`[${esc(l.t)}] ${esc(l.tool)} ${esc(l.s)} ${esc(l.d)}`).join('\n')||'暂无'}</div></div>`:'';
setHtml($('sh'),`<div class="f" style="padding:6px 12px"><b>PocketMCP</b><span class="tg p">${B?'本机':'Termux'}</span><i class="g"></i>${bt('s','⚙','h p')}${bt('x','×','h p')}</div><div class="sc"><div class="cd"><div class="f"><b class="e">${esc(hn)}</b><span class="tg p ${cfg.readOnly?'':'ok'}">${cfg.readOnly?'只读':'可读写'}</span></div><div class="m" style="margin:3px 0 8px">${esc(hs)}</div>${bt('p',esc(pri),'pr h p w')}${B&&(on||pm==='prompt')?bt('k','换目录'):''}</div><div class="rw">${Q.map(([l],i)=>`<button class="pl p" data-q="${i}">${l}</button>`).join('')}</div>${bH}${sH}</div>`);
}

$('sh').onclick=async e=>{
const b=e.target.closest('button');if(!b)return;const d=b.dataset,B=cfg.mode==='browser',on=B?pm==='granted':tOk,k=d.k;
if(k==='x')op=0,ren();else if(k==='s')so=!so,ren();else if(k==='k')pick();else if(k==='r')ref(cwd);else if(k==='c')pv=0,ren();else if(k==='t')ping();else if(k==='d')logs=[],ren();
else if(k==='y')navigator.clipboard?.writeText(J(logs,null,2)).then(()=>tip('已复制'));
else if(k==='p')B?(on?ins(bp())&&(op=0,ren()):pm==='prompt'?rst():pick()):(tOk?ins(bp())&&(op=0,ren()):ping());
else if(d.q!=null){const t=Q[+d.q][1];ins(t?bp()+'\n\n'+t:buildRemind())&&(op=0,ren());}
else if(d.b!=null)ref(d.b);else if(d.a!=null)ins('@'+d.a,1)&&tip('@'+d.a);
else if(d.m)cfg.mode=d.m,sv(),ren();else if(d.v)cfg.variant=d.v,sv(),ren();
else if(d.o!=null)d.d==='1'?(fq='',ref(d.o)):(pv={p:d.o,t:(await bfs.call('fs_read',{path:d.o,start_line:1,end_line:120})).output.slice(0,4096)},ren());
};
$('sh').oninput=e=>{e.target.id==='fq'&&(fq=e.target.value,ren(),$('fq')?.focus());};
$('sh').onchange=e=>{const t=e.target,d=t.dataset;d.c?(cfg[d.c]=t.checked,sv(),d.c==='readOnly'&&ren()):d.f&&(cfg[d.f]=d.f==='termuxUrl'?(t.value=tmx.normalizeBase(t.value)):d.f==='token'?t.value.trim():t.value,d.f!=='custom'&&tmx.reset(),sv());};
$('ov').onclick=e=>{e.target===$('ov')&&(op=0,ren());};

const fab=$('fab'),sp=(l,t)=>O.assign(fab.style,{left:l+'px',top:t+'px',right:'auto',bottom:'auto'});
Number.isFinite(cfg.fx)&&Number.isFinite(cfg.fy)&&sp(cl(cfg.fx,8,innerWidth-76),cl(cfg.fy,8,innerHeight-56));
const endD=(e,tap)=>{if(!dg)return;const mv=dg.m,r=fab.getBoundingClientRect();try{e?.pointerId!=null&&fab.releasePointerCapture(e.pointerId);}catch{}mv?(cfg.fx=Math.round(r.left),cfg.fy=Math.round(r.top),sv()):tap&&(op=!op,ren());dg=0;};
fab.onpointerdown=e=>{const r=fab.getBoundingClientRect();dg={id:e.pointerId,x:e.clientX,y:e.clientY,l:r.left,t:r.top,m:0};try{fab.setPointerCapture(e.pointerId);}catch{}};
fab.onpointermove=e=>{if(!dg||e.pointerId!==dg.id)return;const dx=e.clientX-dg.x,dy=e.clientY-dg.y;if(!dg.m&&Math.hypot(dx,dy)>6)dg.m=1;dg.m&&sp(cl(dg.l+dx,8,innerWidth-fab.offsetWidth-8),cl(dg.t+dy,8,innerHeight-fab.offsetHeight-8));};
fab.onpointerup=e=>endD(e,1);fab.onpointercancel=e=>endD(e,0);fab.addEventListener('touchcancel',()=>endD(0,0));

const runC=async c=>{const r=await(cfg.mode==='termux'?tmx:bfs).call(c.tool,c.args);addL(c.tool,r.status,c.args?.path||c.args?.command||r.output);cfg.mode==='browser'&&r.status==='ok'&&TOOL_DEF[c.tool]?.tier!=='readOnly'&&op&&ref(cwd);return{id:c.id,tool:c.tool,status:r.status,output:r.output};};
const pump=()=>{!act&&aq.length&&(act=aq.shift());renA();};
const resA=async y=>{const x=act;act=0;pump();x&&x.r(y?await runC(x.c):(addL(x.c.tool,'denied',x.c.args?.path),{id:x.c.id,tool:x.c.tool,status:'error',output:'Denied by user.'}));};
const enq=cs=>{const st={r:Array(cs.length),n:cs.length,done:false},fin=(i,r)=>{if(st.done)return;st.r[i]=r;if(!--st.n){st.done=true;cfg.autoInsert?ins(formatToolResults(st.r),0,1,cfg.autoSend):tip(`完成 ${st.r.length} 项`);op&&ren();}};cs.forEach((c,i)=>{if(c.parseError)return fin(i,{id:c.id,tool:c.tool,status:'error',output:'ERR parse_json: '+c.parseError});const v=validateArgs(c.tool,c.args);if(!v.ok)return addL(c.tool,'error',v.error),fin(i,{id:c.id,tool:c.tool,status:'error',output:v.error});shouldAutoRun(c.tool,cfg)?runC(c).then(r=>fin(i,r)):new Promise(r=>{aq.push({c,r});pump();}).then(r=>fin(i,r));});};

const clrH=()=>{hyd=0;clearTimeout(hT);},txts=()=>qA('model-response,ms-chat-turn[data-turn-role=Model],.model-response-text').filter(n=>!n.closest('#pmcp-root,user-query,.user-query-container,ms-chat-turn[data-turn-role=User],textarea,[contenteditable]')&&n.textContent?.includes('<pocket_mcp_call>')).map(n=>n.textContent);
const bump=()=>{hyd=1;clearTimeout(hT);hT=setTimeout(()=>{hyd=0;},4e3);txts().map(t=>parseToolCalls(t,seen));};
const scan=()=>{if(location.href!==url)return url=location.href,bump();if(D.querySelector(STOP_S))return wB=1;wB&&(wB=0,clrH());if(hyd)return bump();const f=txts().flatMap(t=>parseToolCalls(t,seen));f.length&&enq(f);};
D.addEventListener('click',e=>e.target?.closest?.(SS)&&clrH(),true);
D.addEventListener('keydown',e=>e.key==='Enter'&&!e.shiftKey&&e.target?.closest?.('rich-textarea,textarea,[contenteditable]')&&clrH(),true);
new MutationObserver(()=>{clearTimeout(sT);sT=setTimeout(scan,260);}).observe(D.body||D.documentElement,{childList:true,subtree:true,characterData:true});
setInterval(()=>location.href!==url?(url=location.href,bump()):wB&&!D.querySelector(STOP_S)&&scan(),800);
bump();
idb('readonly',s=>s.get('r')).then(async h=>{if(!h)return sf();rH=h;try{pm=(await h.queryPermission({mode:cfg.readOnly?'read':'readwrite'}))==='granted'?'granted':'prompt';pm==='granted'&&await ref('');}catch{pm='prompt';}sf();});
})();

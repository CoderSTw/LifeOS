// 令牌不再写死在源码里（2026-11-05 审计清除），统一走 scripts/_token.mjs。
import { readToken, authHeaders } from "./_token.mjs";
const BASE="https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H=authHeaders(readToken());
async function j(m,p,b,a=true){const t0=Date.now();try{const r=await fetch(BASE+p,{method:m,headers:a?H:(b?{"Content-Type":"application/json"}:{}),body:b?JSON.stringify(b):undefined});const ms=Date.now()-t0;let x="";try{x=await r.text();}catch{}let o=null;try{o=JSON.parse(x);}catch{}return{status:r.status,ms,o,raw:x.slice(0,400)};}catch(e){return{status:"ERR",ms:Date.now()-t0,raw:String(e)};}}
function line(l,r){const p=r.o?JSON.stringify(r.o).slice(0,420):r.raw.slice(0,420);console.log(`[${r.status}] ${r.ms}ms  ${l}\n   ${p.replace(/\n/g," ")}\n`);}
(async()=>{
  line("GET /m/api/tasks/list", await j("GET","/m/api/tasks/list"));
  line("GET /api/tasks/list", await j("GET","/api/tasks/list"));
  line("GET /api/ai/router (无鉴权)", await j("GET","/api/ai/router",null,false));
  // 一个需要检索的开放问题，验证 RAG 走模型
  line("POST /api/ai-chat 内容: 我大学学的什么专业", await j("POST","/api/ai-chat",{content:"我大学学的是什么专业"}));
})();

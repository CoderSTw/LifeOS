// 令牌不再写死在源码里（2026-11-05 审计清除），统一走 scripts/_token.mjs。
import { readToken, authHeaders } from "./_token.mjs";
const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());
async function j(method, path, body, auth=true) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, { method, headers: auth?H:(body?{"Content-Type":"application/json"}:{}), body: body?JSON.stringify(body):undefined });
    const ms = Date.now()-t0; let text=""; try{text=await res.text();}catch{}
    let obj=null; try{obj=JSON.parse(text);}catch{}
    return {status:res.status,ms,obj,raw:text.slice(0,500)};
  } catch(e){return {status:"ERR",ms:Date.now()-t0,raw:String(e),obj:null};}
}
function line(l,r){const p=r.obj?JSON.stringify(r.obj).slice(0,360):r.raw.slice(0,360);console.log(`[${r.status}] ${r.ms}ms  ${l}\n   ${p.replace(/\n/g," ")}\n`);}
(async()=>{
  line("GET /api/ai/router (无鉴权)", await j("GET","/api/ai/router",null,false));
  line("GET /api/kit/tasks (大任务列表)", await j("GET","/api/kit/tasks"));
  line("GET /api/kit/cards?status=pending (待确认)", await j("GET","/api/kit/cards?status=pending"));
  line("GET /api/kit/cards?status=done (已完成)", await j("GET","/api/kit/cards?status=done"));
  line("POST /api/ai-chat content=我叫什么", await j("POST","/api/ai-chat",{content:"我叫什么名字"}));
  line("POST /api/ai-chat content=什么时候买房", await j("POST","/api/ai-chat",{content:"我什么时候在青岛买的房"}));
  line("POST /api/ai-chat content=母亲叫什么", await j("POST","/api/ai-chat",{content:"我母亲叫什么名字"}));
})();

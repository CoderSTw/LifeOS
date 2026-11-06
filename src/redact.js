// 路由前脱敏：发给"意图判断/扩写"这类外部小模型的，不该是他的人名、金额、证件号。
// 原则：分类任务只需要句式，不需要事实。所以先把可识别信息换成占位符，命中后再用全文继续。
//
// 代价：人名表一天读一次 D1（lifeos_person），缓存在 KV；读不到就只做数字/证件脱敏，不阻塞链路。
const CACHE_KEY = "router:names:v1";
const CJK_NAME = /^[\u4e00-\u9fff·]{2,5}$/;

export function maskText(text, names = []) {
  let s = String(text || "");
  // 1) 人名：按长度从长到短替换，避免"小王"先被"王"吃掉
  const sorted = names.filter((n) => n && n.length >= 2).sort((a, b) => b.length - a.length);
  for (const n of sorted) {
    if (!s.includes(n)) continue;
    s = s.split(n).join("某人");
  }
  // 2) 证件/电话/邮箱/数字（金额、日期、房号也一并对齐——分类不依赖它们）
  s = s.replace(/[0-9]{17}[0-9Xx]/g, "【证件号】");
  s = s.replace(/1[3-9][0-9]{9}/g, "【手机号】");
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "【邮箱】");
  s = s.replace(/[0-9]+(?:\.[0-9]+)?/g, "【数字】");
  return s;
}

export async function loadMaskNames(env) {
  if (!env || !env.KV) return [];
  try {
    const hit = await env.KV.get(CACHE_KEY, "json");
    if (Array.isArray(hit)) return hit;
  } catch { /* 读不到就重建 */ }
  const names = [];
  try {
    if (env.DB) {
      const r = await env.DB.prepare("SELECT canonical_name AS a, display_name AS b FROM lifeos_person WHERE deleted_at IS NULL LIMIT 500").all();
      for (const row of (r && r.results) || []) {
        for (const v of [row.a, row.b]) {
          const n = String(v || "").trim();
          if (CJK_NAME.test(n) && !names.includes(n)) names.push(n);
        }
      }
    }
  } catch { /* 表不存在/额度不够都不影响分类 */ }
  try { await env.KV.put(CACHE_KEY, JSON.stringify(names), { expirationTtl: 86400 }); } catch { /* 记账失败不拖垮 */ }
  return names;
}

// 默认**不脱敏**（Owner 2026-11-06 决定：准确率优先；外发与千问办公同级，已按批豁免）。
// 只有显式打开 ROUTER_REDACT=1 才走上面的替换；扩写类任务必须不脱敏（它要输出真实名字）。
export async function maskForRouter(env, text) {
  if (String((env && env.ROUTER_REDACT) || "0") !== "1") return { masked: String(text || ""), maskedCount: 0 };
  let names = [];
  try { names = await loadMaskNames(env); } catch { names = []; }
  const masked = maskText(text, names);
  return { masked, maskedCount: masked === String(text || "") ? 0 : 1 };
}

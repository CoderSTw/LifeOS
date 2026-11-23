// LifeOS 人名错字自动归一 · P1-6（2026-11-23，用户拍板"一步到位"）
//
// 场景：语音输入把同一个人打成同音错字（王磊→王蕾/王来），前后不一致但明显同一人。
// 三条判定（缺一不可，用户批准）：
//   ① 形近/同音：与档案 canonical_name 等长、编辑距离=1；
//   ② 学习门槛：该字位 (错字→正字) 在 lifeos_name_equiv 里累计≥2 次
//      （等价对从用户人工更正 doc_corrections 学来，错两次才学乖；门槛内零自动行为——安全起步）；
//   ③ 无歧义：纠正后的名字在档案里唯一命中一个 active canonical_name。
//
// 红线：只改派生候选字段（ctx.who），L0 原文一字不动；每次自动处理留痕进
// lifeos_confirm_batch（action='auto_normalize'，确认中心可见、可复查）。
//
// 循环约束：本模块零 import，纯函数 + 注入的查询回调，任何调用方都能挂。

const MIN_HITS = 2;   // 同一 (错字→正字) 至少被人工更正两次才敢自动应用

// 学习库刷新：扫 doc_corrections 里"等长、只差一个字、目标命中 canonical_name"的更正，
// 把 (错字→正字) 累计进 lifeos_name_equiv。
// 增量幂等：只扫 id>afterId 的新更正（游标由调用方存 KV），重复执行不会虚增 hits——
// hits 的语义是"该等价对被人工更正过的次数"，是学习门槛 MIN_HITS 的分母，不能注水。
export async function refreshNameEquiv(env, { limit = 200, afterId = 0 } = {}) {
  const rows = await env.DB.prepare(
    "SELECT id, old_text, new_text, edited_at FROM doc_corrections WHERE id > ?1 ORDER BY id ASC LIMIT ?2"
  ).bind(afterId, limit).all();
  const names = await env.DB.prepare(
    "SELECT canonical_name FROM lifeos_person WHERE status='active' AND COALESCE(deleted_at,'')=''"
  ).all();
  const nameSet = new Set((names.results || []).map((r) => String(r.canonical_name || "").trim()).filter(Boolean));
  const now = new Date().toISOString();
  let learned = 0, maxId = afterId;
  for (const c of (rows.results || [])) {
    maxId = Math.max(maxId, Number(c.id) || 0);
    const o = String(c.old_text || "").trim(), nw = String(c.new_text || "").trim();
    if (!o || !nw || o === nw || o.length !== nw.length || o.length > 30 || o.length < 2) continue;
    if (!nameSet.has(nw)) continue;              // 更正目标必须是档案里已确认的人
    let diff = -1;
    for (let i = 0; i < o.length; i++) {
      if (o[i] !== nw[i]) { if (diff >= 0) { diff = -2; break; } diff = i; }
    }
    if (diff < 0) continue;                      // 只对"等长仅一位差"的人名级更正学习
    const fromCh = o[diff], toCh = nw[diff];
    if (!/[一-龥]/.test(fromCh) || !/[一-龥]/.test(toCh)) continue;
    const r = await env.DB.prepare(
      "INSERT INTO lifeos_name_equiv (from_char, to_char, canonical_name, hits, first_seen, last_seen) " +
      "VALUES (?,?,?,1,?,?) ON CONFLICT(from_char,to_char) DO UPDATE SET " +
      "hits=hits+1, canonical_name=excluded.canonical_name, last_seen=excluded.last_seen"
    ).bind(fromCh, toCh, nw, now, now).run();
    if (r && r.meta && r.meta.changes) learned++;
  }
  return { ok: true, learned, scanned: (rows.results || []).length, names: nameSet.size, max_id: maxId };
}

// 核心判定：给定抽取到的 who，返回 {from,to} 或 null（不动）。
// 查询注入：{ equivOf(ch) -> [{to_char,hits,canonical_name}] , personExists(name) -> bool }
export async function normalizeWho(who, { equivOf, personExists }) {
  const w = String(who || "").trim();
  if (!w || w.length < 2 || w.length > 6) return null;
  if (!/^[一-龥]+$/.test(w)) return null;        // 只处理纯中文人名
  // ① 收集每一位的可替换字（学习门槛内）
  const slots = [];
  for (let i = 0; i < w.length; i++) {
    const opts = (await equivOf(w[i])) || [];
    const good = opts.filter((o) => Number(o.hits) >= MIN_HITS);
    if (good.length) slots.push({ pos: i, opts: good.slice(0, 3) });
  }
  if (!slots.length || slots.length > 2) return null;   // 多处疑似错字超出保守边界
  // ② 枚举替换组合，要求纠正串在档案唯一命中
  const seen = new Set();
  const cands = [];
  (function walk(idx, chars) {
    if (idx === slots.length) { const s = chars.join(""); if (s !== w && !seen.has(s)) { seen.add(s); cands.push(s); } return; }
    const { pos, opts } = slots[idx];
    const saved = chars[pos];
    for (const o of opts) { chars[pos] = o.to_char; walk(idx + 1, chars); }
    chars[pos] = saved;
    walk(idx + 1, chars);                        // 也允许该位不换（组合覆盖多位错各取其一）
  })(0, w.split(""));
  const hitNames = [];
  for (const cand of cands) {
    if (await personExists(cand)) hitNames.push(cand);
  }
  if (hitNames.length !== 1) return null;        // 0 命中或歧义 → 交人工
  const target = hitNames[0];
  let diff = 0;
  for (let i = 0; i < w.length; i++) if (w[i] !== target[i]) diff++;
  if (diff < 1) return null;
  return { from: w, to: target, diff };
}

// 便捷包装：查等价表 + 人物表（生产注入用）。
export function makeDbLookups(env) {
  return {
    async equivOf(ch) {
      try {
        const r = await env.DB.prepare(
          "SELECT to_char, hits, canonical_name FROM lifeos_name_equiv WHERE from_char=?"
        ).bind(ch).all();
        return r.results || [];
      } catch { return []; }
    },
    async personExists(name) {
      try {
        const r = await env.DB.prepare(
          "SELECT 1 AS x FROM lifeos_person WHERE status='active' AND COALESCE(deleted_at,'')='' " +
          "AND canonical_name=? LIMIT 1"
        ).bind(name).first();
        return !!r;
      } catch { return false; }
    }
  };
}

// 挂接点高层函数：归一 + 批次留痕。返回 null 表示未改动。
export async function normalizeWhoAndLog(env, who) {
  try {
    const res = await normalizeWho(who, makeDbLookups(env));
    if (!res) return null;
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO lifeos_confirm_batch " +
      "(batch_id, item_type, target_ref, fact_key, action, before_status, wrote_fact, created_at) " +
      "VALUES (?,?,?,?,?,?,?,?)"
    ).bind("AUTO-" + now.slice(0, 10), "name_equiv", res.from, res.to,
      "auto_normalize", "n/a", 0, now).run();
    return res;
  } catch { return null; }
}

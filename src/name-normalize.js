// LifeOS 人名错字自动归一 · P1-6（2026-11-23）· P1-10 逻辑重构（同日）
//
// 场景：语音输入把同一个人打成同音/形近错字（王磊↔王蕾/王来），前后不一致但明显同一人。
//
// P1-10 修的致命逻辑 bug（Owner 点名）：
//   旧版学的是**单字**等价对（如 束→王），应用时只检查"纠正后的目标名是不是档案里的人"，
//   **从不检查源名本身是不是一个真实的活人**。束磊（室友）与王磊（本人）只差一个字、
//   且都是档案里两个独立真人——一旦 (束→王) 学到门槛，"束磊"会被自动改写成"王磊"，
//   等于把两个真实的人合并。更荒谬的是单字对把"姓氏束"当成"姓氏王的错别字"全局套用。
//   这套逻辑从设计上就无法区分"打错的字"和"另一个真实存在的人"。
//
// 新三条判定（缺一不可，比旧版更严）：
//   ① 整名等价对：从 doc_corrections 学的是**具体姓名对**（束磊→王磊 / 王蕾→王磊），
//      不再是单字，杜绝跨姓名的错误泛化；
//   ② 学习时硬拒绝"两个都是档案已确认的人"的更正——你永远学不出"束磊=王磊"这种
//      真人合并（Owner 从没、也永远不会把室友更正成本人）；
//   ③ 应用时：源名若本身已是档案里的人 → 直接不动（登记过的姓名＝正确拼写）；
//      纠正目标必须是档案已确认的人；且等价对须累计 ≥MIN_HITS 次人工更正。
//
// 红线不变：自动归一只改派生候选字段（ctx.who），L0 原文一字不动；
// 每次自动处理留痕进 lifeos_confirm_batch（action='auto_normalize'，确认中心可见可查）。
//
// 循环约束：本模块零 import，纯函数 + 注入的查询回调，任何调用方都能挂。

const MIN_HITS = 2;   // 同一个"具体姓名对"至少被人工更正两次才敢自动应用（比旧版更保守）

// 学习库刷新：扫 doc_corrections 里"等长、仅一位差、目标是档案已确认人名、
// 且源名不是档案里另一个真人"的更正，把**整名对 (oldName→newName)** 累计进 lifeos_name_pair。
// 增量幂等：只扫 id>afterId 的新更正（游标由调用方存 KV），重复执行不虚增 hits。
export async function refreshNameEquiv(env, { limit = 200, afterId = 0 } = {}) {
  const rows = await env.DB.prepare(
    "SELECT id, old_text, new_text, edited_at FROM doc_corrections WHERE id > ?1 ORDER BY id ASC LIMIT ?2"
  ).bind(afterId, limit).all();
  const names = await env.DB.prepare(
    "SELECT canonical_name FROM lifeos_person WHERE status='active' AND COALESCE(deleted_at,'')=''"
  ).all();
  const nameSet = new Set((names.results || []).map((r) => String(r.canonical_name || "").trim()).filter(Boolean));
  const now = new Date().toISOString();
  let learned = 0, skippedKnown = 0, maxId = afterId;
  for (const c of (rows.results || [])) {
    maxId = Math.max(maxId, Number(c.id) || 0);
    const o = String(c.old_text || "").trim(), nw = String(c.new_text || "").trim();
    if (!o || !nw || o === nw) continue;
    if (o.length !== nw.length || o.length < 2 || o.length > 6) continue;   // 整名长度门禁
    if (!/^[一-龥]+$/.test(o) || !/^[一-龥]+$/.test(nw)) continue;            // 纯中文人名
    if (!nameSet.has(nw)) continue;              // 目标必须是档案里已确认的人
    // ② 源名本身也是档案里的真人 → 这是两个不同的人，绝不是错字，永不学习。
    if (nameSet.has(o)) { skippedKnown++; continue; }
    // 只允许"等长仅一位差"（形近/同音单字错）的整名更正。
    let diff = 0;
    for (let i = 0; i < o.length; i++) if (o[i] !== nw[i]) diff++;
    if (diff !== 1) continue;
    const r = await env.DB.prepare(
      "INSERT INTO lifeos_name_pair (from_name, to_name, hits, first_seen, last_seen) " +
      "VALUES (?,?,1,?,?) ON CONFLICT(from_name,to_name) DO UPDATE SET " +
      "hits=hits+1, last_seen=excluded.last_seen"
    ).bind(o, nw, now, now).run();
    if (r && r.meta && r.meta.changes) learned++;
  }
  return { ok: true, learned, skipped_known_person: skippedKnown, scanned: (rows.results || []).length, names: nameSet.size, max_id: maxId };
}

// 核心判定：给定抽取到的 who，返回 {from,to,diff} 或 null（不动）。
// 注入：{ pairOf(name) -> [{to_name,hits}] , personExists(name) -> bool }
export async function normalizeWho(who, { pairOf, personExists }) {
  const w = String(who || "").trim();
  if (w.length < 2 || w.length > 6) return null;
  if (!/^[一-龥]+$/.test(w)) return null;        // 只处理纯中文人名
  // ③ 源名本身已是档案里的人 → 登记过的姓名＝正确拼写，绝不动（保护束磊/王磊等真人）。
  if (await personExists(w)) return null;
  // 取该具体姓名学到的等价对（整名级），未达人工更正门槛的不应用。
  const opts = ((await pairOf(w)) || []).filter((o) => Number(o.hits) >= MIN_HITS && o.to_name && o.to_name !== w);
  if (!opts.length) return null;
  // 目标必须仍是档案里已确认的人；多个不同目标 → 歧义，交人工。
  const targets = [];
  for (const o of opts) {
    if (await personExists(o.to_name)) targets.push(o.to_name);
  }
  const uniq = [...new Set(targets)];
  if (uniq.length !== 1) return null;
  const to = uniq[0];
  let diff = 0;
  const len = Math.max(w.length, to.length);
  for (let i = 0; i < len; i++) if (w[i] !== to[i]) diff++;
  if (diff < 1) return null;
  return { from: w, to, diff };
}

// 便捷包装：查整名等价对 + 人物表（生产注入用）。
export function makeDbLookups(env) {
  return {
    async pairOf(name) {
      try {
        const r = await env.DB.prepare(
          "SELECT to_name, hits FROM lifeos_name_pair WHERE from_name=?"
        ).bind(name).all();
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

// P1-11 人物候选转正：candidate → active（accept）/ rejected（reject）。
// 这是人名归一真正通电的开关——refreshNameEquiv/normalizeWho 都只认 active 人物。
// 只动 candidate 状态的行；reject 不删数据，authority 侧 superseded/merge 语义不受影响。
export async function personDecide(env, body) {
  const perId = String(body.per_id || "").trim();
  const action = String(body.action || "").trim();
  if (!perId || (action !== "accept" && action !== "reject")) return { ok: false, code: "per_id_or_action_bad" };
  const now = new Date().toISOString();
  if (action === "accept") {
    const r = await env.DB.prepare(
      "UPDATE lifeos_person SET status='active', review_status='confirmed', reviewed_by='confirm_center', " +
      "reviewed_at=?, updated_at=? WHERE per_id=? AND status='candidate'"
    ).bind(now, now, perId).run();
    const ok = !!(r && r.meta && r.meta.changes);
    return ok ? { ok: true, per_id: perId, status: "active" } : { ok: false, code: "not_candidate" };
  }
  const r = await env.DB.prepare(
    "UPDATE lifeos_person SET status='rejected', review_status='rejected', reviewed_by='confirm_center', " +
    "reviewed_at=?, updated_at=? WHERE per_id=? AND status='candidate'"
  ).bind(now, now, perId).run();
  const ok = !!(r && r.meta && r.meta.changes);
  return ok ? { ok: true, per_id: perId, status: "rejected" } : { ok: false, code: "not_candidate" };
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

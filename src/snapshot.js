// ============================================================
// 展示型数据的快照层（2026-12-03 · D1 读额度治理，见 docs/BACKLOG.md U-064）
//
// 病根：额度弹窗、首页「一眼」、成本面板、档案库首页这些「看一眼」的接口，
//       每次打开都把整表或 48 小时明细重算一遍。用户点得越勤，D1 读得越多，
//       页面也越卡。D1 免费档只有 500 万行读/天。
//
// 做法：算一次，把结果存进 lifeos_snapshot（1 行），之后只读这 1 行。
//   - TTL 到期才重算；
//   - 关键写入点调 markDirty()，下一次打开立刻重算（「刚记的要立刻看到」）；
//   - 表不存在 / 读失败 / 写失败，一律静默降级为直接算，绝不让页面挂。
//
// 为什么不用 KV 存快照：KV 免费档每天只有 1000 次写，AI 每调一次都要标脏的话很快写满；
// D1 每天有 10 万行写，用 D1 存快照更稳，读 1 行的成本也比扫几千行低三个数量级。
// ============================================================

const DEFAULT_TTL_S = 600;

// 统一的脏值时间戳：dirty 行没有真正的计算结果，读的时候必须当"没有"。
const DIRTY_STAMP = "1970-01-01T00:00:00.000Z";

// 读快照。命中返回 body（带 snapshot_at），未命中/过期/脏/表缺失都返回 null。
export async function readSnapshot(env, key, ttlSec = DEFAULT_TTL_S, nowMs = Date.now()) {
  if (!env || !env.DB) return null;
  try {
    const r = await env.DB.prepare(
      "SELECT body, built_at, dirty FROM lifeos_snapshot WHERE key=?1"
    ).bind(String(key)).first();
    if (!r || !r.body) return null;
    if (Number(r.dirty) === 1) return null;
    const at = Date.parse(String(r.built_at || ""));
    if (!Number.isFinite(at)) return null;
    const ttl = Math.max(0, Number(ttlSec) || 0) * 1000;
    if (nowMs - at > ttl) return null;
    let body = null;
    try { body = JSON.parse(r.body); } catch { return null; }
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return Object.assign({ snapshot_at: r.built_at }, body);
  } catch {
    // 表还没建（老库）或 D1 抖动：当作没命中，让调用方直接算。
    return null;
  }
}

// 写快照。失败只返回 false，不抛。
export async function writeSnapshot(env, key, body, nowMs = Date.now()) {
  if (!env || !env.DB || !body || typeof body !== "object") return false;
  try {
    const at = new Date(Number(nowMs) || Date.now()).toISOString();
    await env.DB.prepare(
      "INSERT INTO lifeos_snapshot (key, body, built_at, dirty) VALUES (?1,?2,?3,0) " +
      "ON CONFLICT(key) DO UPDATE SET body=excluded.body, built_at=excluded.built_at, dirty=0"
    ).bind(String(key), JSON.stringify(body), at).run();
    return true;
  } catch {
    return false;
  }
}

// 标脏：有人动了数据，相关快照下次打开必须重算。
// 只写 1 行，不重算；失败也无所谓——TTL 到期照样会重算，只是慢一点。
export async function markDirty(env, keys) {
  const list = (Array.isArray(keys) ? keys : [keys]).filter(Boolean).map(String);
  if (!env || !env.DB || !list.length) return;
  for (const k of list) {
    try {
      await env.DB.prepare(
        "INSERT INTO lifeos_snapshot (key, body, built_at, dirty) VALUES (?1,'{}',?2,1) " +
        "ON CONFLICT(key) DO UPDATE SET dirty=1"
      ).bind(k, DIRTY_STAMP).run();
    } catch { /* 标脏失败不影响主流程 */ }
  }
}

// 核心：命中就返回快照，没命中就现算一次并写回。
// producer 抛错时原样抛出，交给调用方已有的 catch/降级逻辑处理。
export async function getOrBuild(env, key, ttlSec, producer, nowMs = Date.now()) {
  const hit = await readSnapshot(env, key, ttlSec, nowMs);
  if (hit) return hit;
  const body = await producer();
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const at = new Date(Number(nowMs) || Date.now()).toISOString();
    await writeSnapshot(env, key, body, nowMs);
    return Object.assign({ snapshot_at: at }, body);
  }
  return body;
}

// 给前端看的「数据截至」：快照时间转北京时间 HH:MM。拿不到就不给，不编。
export function snapshotLabel(snapshotAt) {
  const ms = Date.parse(String(snapshotAt || ""));
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + 8 * 3600 * 1000);
  return d.toISOString().slice(11, 16);
}

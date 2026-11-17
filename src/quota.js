// ============================================================
// D1 额度护栏（quota）
//
// 为什么要有这个文件（2026-11-05 的事故换来的）：
//   为了做分段索引，一天之内往 D1 写了 4 万段、又用循环反复去 JOIN 那张 4 万行的表找"还没建的文档"。
//   结果免费档两个额度当天双双打满：写 10 万行/天先撞（记一笔报 400），
//   读 500 万行/天再撞（全站 503）。 Owner 明确不升付费档，
//   所以额度必须**自己算着花**，而不是等 Cloudflare 报错才知道。
//
// 口径：
//   - 交互式写入（他记一句话 = 2 行）不占这个预算，也几乎不消耗什么。
//   - 批量任务（回填、重算、重建索引）一律先申请预算；申请不到就不跑。
//   - 计数存在 KV（KV 与 D1 是两套额度，不会因为计数本身把 D1 额度吃掉）。
//
// 参照：Stripe / Cloudflare 自身的 rate-limit 思路 = 令牌桶 + 明确的重试时间，
//       不靠"失败了再说"，而是事前拒绝并说明几点能恢复。
// ============================================================

const DAY_SEC = 86400;

function dayKey() {
  // 按北京时间切一天，和他心里"今天"一致
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

async function readCount(env, name) {
  if (!env || !env.KV) return { ok: false, value: 0, error: "no_kv" };
  try {
    const v = await env.KV.get("quota:" + name + ":" + dayKey());
    const n = v == null ? 0 : Number(v);
    if (!Number.isFinite(n)) return { ok: false, value: 0, error: "bad_value" };
    return { ok: true, value: n };
  } catch (e) { return { ok: false, value: 0, error: String(e && e.message || e).slice(0, 80) }; }
}

async function addCount(env, name, delta) {
  if (!env || !env.KV || !delta) return;
  try {
    const k = "quota:" + name + ":" + dayKey();
    const cur = Number(await env.KV.get(k)) || 0;
    await env.KV.put(k, String(cur + delta), { expirationTtl: DAY_SEC * 2 });
  } catch { /* 计数失败绝不能影响主流程 */ }
}

// 批量任务开工前申请额度。rows = 预计要写进行里的行数（含触发器带出来的）。
export async function takeBulkWriteBudget(env, rows, opts = {}) {
  const cap = Math.max(0, Number(opts.cap || env.BULK_WRITE_ROWS_PER_DAY || 20000));
  const read = await readCount(env, "bulk_write");
  // fail-closed：额度读不到时绝不按"0 已用"放行——2026-11-05 就是计数异常
  // 叠加批量写入把 D1 免费档写爆。读失败就拒绝本次，等 KV 恢复。
  if (!read.ok) {
    return { ok: false, used: 0, cap, left: 0, want: rows,
      reason: "额度计数读取失败，已拒绝本次批量写入以避免打爆 D1；稍后重试（" + (read.error || "kv_unavailable") + "）" };
  }
  const used = read.value;
  const left = Math.max(0, cap - used);
  if (rows > left) {
    return { ok: false, used, cap, left, want: rows,
      reason: "今日批量写入预算只剩 " + left + " 行，本次要 " + rows + " 行；明天 00:00（北京 08:00）重置" };
  }
  await addCount(env, "bulk_write", rows);
  return { ok: true, used: used + rows, cap, left: left - rows, want: rows };
}

// 已经发生的批量写入也记一笔（用于没有"预估"机会的老路径）
export async function countBulkWrites(env, rows) { return addCount(env, "bulk_write", rows); }
export async function countReads(env, rows) { return addCount(env, "d1_rows_read", rows); }

// 给成本面板/设置页看的额度概览
export async function quotaState(env) {
  const [bulkWrite, reads] = await Promise.all([
    readCount(env, "bulk_write"), readCount(env, "d1_rows_read")
  ]);
  const cap = Number(env.BULK_WRITE_ROWS_PER_DAY || 20000);
  const bw = bulkWrite.value, rd = reads.value;
  return {
    day: dayKey() + "（北京）",
    quota_readable: bulkWrite.ok && reads.ok,
    bulk_rows_written: bw,
    bulk_rows_cap: cap,
    bulk_rows_left: Math.max(0, cap - bw),
    // D1 免费档硬上限，写死在这里方便他自己核
    d1_free_caps: { rows_written_per_day: 100000, rows_read_per_day: 5000000 },
    d1_rows_read_estimate: rd
  };
}

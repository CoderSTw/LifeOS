// D1 当天额度读数（2026-12-04）
//
// 为什么要单独一个模块：
//   D1 免费档 500 万行读/天、10 万行写/天，按 UTC 00:00（北京 08:00）重置。Worker 内部拿不到
//   "今天一共读了多少行"——每条查询的 meta.rows_read 只报自己那一条。
//   能拿到全天累计的只有 Cloudflare 的 GraphQL Analytics（Dashboard 上 D1 → Metrics
//   用的就是它）。官方说明这份数据是聚合分析口径、不等于账单口径，所以这里算出来的是
//   "够随时看一眼的剩余比例"，不是对账数字。
//
// 成本：
//   一次外部 HTTPS 请求，10 分钟才做一次（走 lifeos_snapshot 的 cf_d1_usage 一行），
//   不查 D1 业务表。没有 CF_ANALYTICS_TOKEN 时静默失败，前端退回只显示模型调用次数。
//
// 口径：
//   date 用 UTC 日期，和 D1 免费档重置时刻一致。

import { getOrBuild } from "./snapshot.js";

const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
const ACCOUNT_ID = "3f95c58ec9c0253da8ace17f7f06e63e";
const DATABASE_ID = "c670fc40-e7aa-4965-8b08-db0ed0ef3e56";
export const D1_FREE_ROWS_READ = 5000000;
export const D1_FREE_ROWS_WRITTEN = 100000;
const USAGE_TTL_S = 600;

const QUERY = `query LifeOSD1Usage($accountTag: string!, $start: Date, $end: Date, $databaseId: string) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      d1AnalyticsAdaptiveGroups(
        limit: 1
        filter: { date_geq: $start, date_leq: $end, databaseId: $databaseId }
      ) {
        sum { rowsRead rowsWritten }
        dimensions { date databaseId }
      }
    }
  }
}`;

export async function d1Usage(env, nowMs = Date.now()) {
  return getOrBuild(env, "cf_d1_usage", USAGE_TTL_S, () => d1UsageUncached(env, nowMs), nowMs);
}

async function d1UsageUncached(env, nowMs) {
  const token = String((env && env.CF_ANALYTICS_TOKEN) || "").trim();
  if (!token) return { ok: false, reason: "no_token" };

  const day = new Date(Number(nowMs) || Date.now()).toISOString().slice(0, 10);
  let raw;
  try {
    const r = await fetch(GRAPHQL_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({
        query: QUERY,
        variables: { accountTag: ACCOUNT_ID, start: day, end: day, databaseId: DATABASE_ID }
      })
    });
    if (!r.ok) return { ok: false, reason: "http_" + r.status };
    raw = await r.json();
  } catch (e) {
    return { ok: false, reason: "fetch_failed" };
  }
  if (!raw || raw.errors && raw.errors.length) return { ok: false, reason: "graphql_error" };

  const accounts = raw.data && raw.data.viewer && raw.data.viewer.accounts;
  const groups = accounts && accounts[0] && accounts[0].d1AnalyticsAdaptiveGroups;
  const sum = groups && groups[0] && groups[0].sum;
  if (!sum) return { ok: false, reason: "no_data" };

  const rowsRead = Math.max(0, Number(sum.rowsRead) || 0);
  const rowsWritten = Math.max(0, Number(sum.rowsWritten) || 0);
  // 读 500 万、写 10 万，两个额度池分开算——不能拿读的分母去算写。
  const pct = (used, free) => Math.max(0, Math.min(100, Math.round((1 - used / free) * 100)));
  const pctRead = pct(rowsRead, D1_FREE_ROWS_READ);
  return {
    ok: true,
    day,
    rows_read: rowsRead,
    rows_written: rowsWritten,
    pct_read: pctRead,
    pct_write: pct(rowsWritten, D1_FREE_ROWS_WRITTEN),
    pct_remaining: pctRead, // 兼容旧快照/旧调用方：这个字段一直表示「读」剩余
    at: new Date(Number(nowMs) || Date.now()).toISOString()
  };
}

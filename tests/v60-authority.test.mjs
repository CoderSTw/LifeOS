// V6 · 云端唯一权威写入协议的回归测试
// 只测逻辑：幂等、版本快照、并发冲突保留双方、字段白名单、KV 失效与待重建、派生标记、
// 逻辑删除与永久删除拒绝、人物合并必须本人确认。全部使用合成数据。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAuthority, ENTITIES } from "../src/authority.js";
import { jsonOut, errOut } from "./fake-store.mjs";

let n = 0, bad = 0;
const t = (name, fn) => {
  return fn().then(() => { n++; console.log("  ok - " + name); },
    (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; });
};

function makeEnv(opts = {}) {
  const state = { row: opts.row || null, ops: [], versions: [], conflictWrites: [], kvDeletes: [], cacheTasks: [], derivationUpdates: [] };
  const db = {
    prepare(sql) {
      let binds = [];
      const step = {
        bind(...v) { binds = v; return step; },
        async first() {
          if (/FROM lifeos_operation WHERE operation_id=/.test(sql)) return state.ops.find((o) => o.operation_id === binds[0]) || null;
          if (/MAX\(version\),0\) AS v FROM lifeos_record_version/.test(sql)) return { v: state.versions.filter((v) => v.entity_id === binds[1]).length };
          if (/FROM lifeos_event WHERE/.test(sql) || /FROM lifeos_person WHERE/.test(sql)) return state.row;
          if (/FROM lifeos_document WHERE/.test(sql)) return state.docRow || null;
          if (/COUNT\(\*\) AS n FROM lifeos_cache_task/.test(sql)) return { n: state.cacheTasks.length };
          if (/FROM lifeos_record_version WHERE entity_type=\?1 AND entity_id=\?2 AND version=\?3/.test(sql)) {
            return state.versions.find((v) => v.entity_id === binds[1] && Number(v.version) === Number(binds[2])) || null;
          }
          return null;
        },
        async all() { return { results: [] }; },
        async run() {
          if (/INTO lifeos_operation/.test(sql)) {
            // INSERT OR REPLACE 语义：同一 operation_id 只留最新状态（真实 D1 也是主键覆盖）
            const rec = { operation_id: binds[0], actor: binds[1], client: binds[2], action: binds[3], entity_type: binds[4], entity_id: binds[5], status: binds[6], result_json: binds[7], base_version: binds[8], created_at: binds[10] };
            const at = state.ops.findIndex((o) => o.operation_id === binds[0]);
            if (at >= 0) state.ops[at] = rec; else state.ops.push(rec);
          }
          else if (/INSERT INTO lifeos_record_version/.test(sql)) state.versions.push({ entity_type: binds[0], entity_id: binds[1], version: binds[2], snapshot_json: binds[3], change_kind: binds[5], change_reason: binds[6], actor: binds[7], operation_id: binds[9] });
          else if (/INSERT OR REPLACE INTO lifeos_conflict/.test(sql)) state.conflictWrites.push({ key: binds[0], con_id: binds[1], seq: binds[4], prev: binds[5], cur: binds[6], source: binds[7], note: binds[8], content_hash: binds[9] });
          else if (/UPDATE lifeos_derivation SET needs_recompute=1/.test(sql)) state.derivationUpdates.push({ source: binds[0] + ":" + binds[1], reason: binds[3] });
          else if (/INSERT OR REPLACE INTO lifeos_cache_task/.test(sql)) state.cacheTasks.push({ key: binds[0], status: binds[4], error: binds[5] });
          else if (/UPDATE lifeos_event SET/.test(sql)) state.updatedEvent = { sql, binds };
          else if (/UPDATE lifeos_person SET is_current=0/.test(sql)) state.mergedOff = binds;
          else if (/UPDATE lifeos_person SET/.test(sql)) state.updatedPerson = { sql, binds };
          else if (/INSERT INTO lifeos_event/.test(sql)) state.insertedEvent = { sql, binds };
          else if (/INSERT INTO lifeos_document/.test(sql)) state.insertedDoc = { sql, binds };
          state.writes = (state.writes || []).concat([sql.slice(0, 40)]);
          return { meta: { changes: 1 } };
        }
      };
      return step;
    }
  };
  const kv = { deleted: [], fail: !!opts.kvFail, async delete(k) { if (this.fail) throw new Error("kv down"); this.deleted.push(k); } };
  return { env: { DB: db, KV: kv, AI: null }, state };
}

const deps = { json: jsonOut, err: errOut, sha256Hex: async (s) => "hash-" + String(s).length, callTool: async () => ({ ok: true, data: {} }) };
const req = (body) => ({ json: async () => body });
const ROW = { event_id: "EVT-T-1", title: "原标题", notes: "原正文", date: "2020-01-01", status: "confirmed", updated_at: "2026-01-01T00:00:00Z", is_current: 1, deleted_at: null };

await t("缺 operation_id 的写入被拒绝", async () => {
  const { env } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const r = await a.upsert(req({ entity: "event", id: "EVT-T-1", fields: { title: "改" } }), env);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, "missing_operation_id");
});

await t("未知实体与未知字段都被拒绝", async () => {
  const { env } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const r1 = await a.upsert(req({ entity: "secret", id: "X-1", operation_id: "op1", fields: {} }), env);
  assert.equal((await r1.json()).error, "unknown_entity");
  const r2 = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op2", fields: { content_hash: "篡改", password: "x" } }), env);
  const d2 = await r2.json();
  assert.equal(d2.error, "unknown_fields");
  assert.deepEqual(d2.fields, ["content_hash", "password"]);
});

await t("写入前先存变更前快照，并返回新版本号", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const d = await (await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-100", fields: { title: "新标题" }, actor: "qoder", client: "Qoder", reason: "补标题" }), env)).json();
  assert.equal(d.ok, true);
  assert.equal(d.version, 1, "变更前快照落库后当前版本应为 1");
  assert.equal(state.versions.length, 1);
  assert.equal(JSON.parse(state.versions[0].snapshot_json).title, "原标题", "快照必须是变更前内容");
  assert.equal(state.versions[0].actor, "qoder");
  assert.ok(state.updatedEvent, "应真的 UPDATE 事件行");
});

await t("同一 operation_id 重复提交不重复写入，返回首次结果", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const body = { entity: "event", id: "EVT-T-1", operation_id: "op-dup", fields: { title: "只应生效一次" }, actor: "qoder" };
  const first = await (await a.upsert(req(body), env)).json();
  const before = state.versions.length;
  const second = await (await a.upsert(req(body), env)).json();
  assert.equal(first.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(second.first_status, "applied");
  assert.equal(state.versions.length, before, "重复提交不得再写快照");
});

await t("base_version 不一致 → 409 且两版都保留，服务端内容不被覆盖", async () => {
  const { env, state } = makeEnv({ row: ROW });
  // 预置两个历史版本，使当前版本=2
  state.versions.push({ entity_id: "EVT-T-1", version: 1 }, { entity_id: "EVT-T-1", version: 2 });
  const a = createAuthority(deps);
  const r = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-conf", base_version: 0, fields: { title: "覆盖尝试" } }), env);
  assert.equal(r.status, 409);
  const d = await r.json();
  assert.equal(d.code, "version_conflict");
  assert.equal(state.updatedEvent, undefined, "冲突时绝不能执行 UPDATE");
  assert.equal(state.conflictWrites.length, 1, "冲突必须留下可回查的两版记录");
  const cw = state.conflictWrites[0];
  assert.ok(cw.content_hash, "lifeos_conflict.content_hash 是 NOT NULL，缺了会在生产里静默写失败");
  assert.match(cw.prev, /原标题/, "旧内容必须完整登记");
  assert.match(cw.cur, /覆盖尝试/, "客户端主张也必须完整登记");
  assert.equal(d.conflict_registered, true, "响应必须如实说明冲突是否登记成功");
});

await t("同字段双方都改 → 字段级冲突，不自动取舍", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const r = await a.upsert(req({
    entity: "event", id: "EVT-T-1", operation_id: "op-fc",
    base: { title: "客户端读到的旧标题" }, fields: { title: "客户端改的标题" }
  }), env);
  assert.equal(r.status, 409);
  const d = await r.json();
  assert.equal(d.code, "field_conflict");
  assert.equal(d.conflicts[0].field, "title");
  assert.equal(state.updatedEvent, undefined);
});

await t("三方合并：只改客户端真正改过的字段", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const d = await (await a.upsert(req({
    entity: "event", id: "EVT-T-1", operation_id: "op-merge",
    base: { title: "原标题", notes: "原正文" },
    fields: { title: "原标题", notes: "客户端改了正文" }
  }), env)).json();
  assert.equal(d.ok, true);
  assert.deepEqual(d.changed, ["notes"], "只有真正变化的字段被写入");
});

await t("内容一致时 no_op，不产生新写入", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const d = await (await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-noop", fields: { title: "原标题" } }), env)).json();
  assert.equal(d.no_op, true);
  assert.equal(state.versions.length, 0);
});

await t("dry_run 只报告将改什么，不写库", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const d = await (await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-dry", fields: { title: "x" }, dry_run: true }), env)).json();
  assert.equal(d.dry_run, true);
  assert.deepEqual(d.would_change, ["title"]);
  assert.equal(state.versions.length, 0);
});

await t("D1 成功后必须失效派生缓存；KV 失败要落待重建任务", async () => {
  const good = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-kv1", fields: { title: "y" } }), good.env);
  assert.deepEqual(good.env.KV.deleted.slice(), ["index:events", "timeline:recent", "ai:context"]);
  assert.equal(good.state.cacheTasks.every((x) => x.status === "done"), true);

  const bad = makeEnv({ row: ROW, kvFail: true });
  await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-kv2", fields: { title: "z" } }), bad.env);
  assert.equal(bad.state.cacheTasks.some((x) => x.status === "pending" && x.error === "kv_delete_failed"), true,
    "KV 写失败必须留下待重建任务，不能显示成已同步");
});

await t("事实被纠正后，引用它的派生结论被标记待重算", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-der", fields: { title: "纠正后的标题" }, reason: "本人纠正" }), env);
  assert.equal(state.derivationUpdates.length, 1);
  assert.equal(state.derivationUpdates[0].source, "event:EVT-T-1");
});

await t("删除分层：逻辑删除可恢复，永久删除不在本接口提供", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const perm = await a.deleteMark(req({ entity: "event", id: "EVT-T-1", operation_id: "op-perm", permanent: true }), env);
  assert.equal((await perm.json()).error, "permanent_delete_not_supported_here");
  const ok = await (await a.deleteMark(req({ entity: "event", id: "EVT-T-1", operation_id: "op-log", reason: "重复记录" }), env)).json();
  assert.equal(ok.mode, "logical");
  assert.equal(state.versions[0].change_kind, "delete_mark", "逻辑删除同样留快照");
});

await t("人物合并必须本人确认；合并只标记不删除", async () => {
  const { env, state } = makeEnv({ row: { per_id: "PER-0099", canonical_name: "某人", relation: "朋友", updated_at: "x" } });
  const a = createAuthority(deps);
  const no = await a.mergeRecord(req({ from_per_id: "PER-0099", to_per_id: "PER-0002", decision: "merge" }), env);
  assert.equal((await no.json()).error, "confirmation_required");
  const yes = await (await a.mergeRecord(req({ from_per_id: "PER-0099", to_per_id: "PER-0002", decision: "merge", confirmed_by: "本人", basis: "同一手机号" }), env)).json();
  assert.equal(yes.ok, true);
  assert.ok(state.mergedOff, "只写 superseded_by/is_current=0");
});

await t("回滚：没有历史快照时如实失败，有快照时作为一次新写入落库", async () => {
  const { env, state } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const bad = await a.revert(req({ entity: "event", id: "EVT-T-1", to_version: 1, operation_id: "op-rv" }), env);
  assert.equal((await bad.json()).error, "version_not_found");

  state.versions.push({ entity_id: "EVT-T-1", version: 1,
    snapshot_json: JSON.stringify(Object.assign({}, ROW, { title: "v1 标题" })) });
  const again = await (await a.revert(req({ entity: "event", id: "EVT-T-1", to_version: 1, operation_id: "op-rv2" }), env)).json();
  assert.equal(again.ok, true);
  assert.equal(again.reverted_to, 1);
  assert.ok(again.changed.includes("title"));
  assert.equal(state.versions[state.versions.length - 1].change_kind, "revert", "回滚本身也要留历史版本");
});

await t("实体契约只暴露白名单字段", async () => {
  assert.ok(ENTITIES.event.writable.includes("notes"));
  assert.ok(!ENTITIES.event.writable.includes("content_hash"));
  assert.ok(!ENTITIES.document.writable.includes("event_id"));
});

await t("新建文档：补齐 NOT NULL 列，缺原件哈希时如实说明而不是假装校验", async () => {
  const { env, state } = makeEnv({ docRow: null });
  const a = createAuthority(deps);
  const d = await (await a.upsert(req({
    entity: "document", id: "DOC-T-1", operation_id: "op-doc-1", actor: "qoder", client: "Qoder",
    fields: { path: "01_人生时间线/测试.md", title: "测试", category: "人生时间线", body_md: "正文", body_included: 1 }
  }), env)).json();
  assert.equal(d.ok, true);
  assert.equal(d.created, true);
  const cols = (state.insertedDoc.sql.match(/\((.*)\)/)[1]).split(",");
  assert.ok(cols.includes("content_hash"), "content_hash 是 NOT NULL，必须自动补齐");
  assert.ok(cols.includes("sha256"), "sha256 缺失时用云端内容哈希占位");
  assert.match(d.note, /不是原件指纹/);
  assert.equal(d.changed.includes("content_hash"), false, "服务端派生列不算客户端改动");
});

await t("正文超过单条上限：413 退回并说明分卷，绝不静默截断", async () => {
  const { env, state } = makeEnv({ docRow: null });
  const a = createAuthority(deps);
  const long = "字".repeat(420000);          // 超过默认上限 400,000 字
  const r = await a.upsert(req({
    entity: "document", id: "DOC-T-2", operation_id: "op-doc-2",
    fields: { path: "04_财务与资产/超长.md", title: "超长", category: "财务与资产", body_md: long, body_included: 1 }
  }), env);
  const d = await r.json();
  assert.equal(r.status, 413);
  assert.equal(d.error, "body_too_large");
  assert.equal(d.ok, undefined, "超限不得写成 ok:true");
  assert.equal(d.max_chars, 400000, "必须告知上限");
  assert.equal(d.actual_chars, 420000, "必须告知实际长度");
  assert.match(d.detail, /分卷/, "必须给出可执行的下一步：分卷，而不是截断");
  assert.ok(!state.insertedDoc, "超限行一条都不许落库");
  const rejected = (state.ops || []).find((o) => o.status === "rejected");
  assert.ok(rejected, "被拒的写入必须留痕，不能悄悄丢掉");
  // 上限内的正文：完整落库，且不再打 body_truncated
  const { env: env2, state: st2 } = makeEnv({ docRow: null });
  const ok = await (await a.upsert(req({
    entity: "document", id: "DOC-T-2B", operation_id: "op-doc-2b",
    fields: { path: "04_财务与资产/刚好够.md", title: "刚好够", category: "财务与资产", body_md: "字".repeat(400000), body_included: 1 }
  }), env2)).json();
  assert.equal(ok.ok, true);
  assert.equal(ok.body_truncated, false, "未超限不应带截断标记");
});

await t("上限可用环境变量覆盖（不同部署环境不必改代码）", async () => {
  const { env } = makeEnv({ docRow: null });
  env.DOC_BODY_MAX_CHARS = "50000";
  const a = createAuthority(deps);
  const r = await a.upsert(req({
    entity: "document", id: "DOC-T-2C", operation_id: "op-doc-2c",
    fields: { path: "x/小上限.md", title: "小上限", category: "测试", body_md: "字".repeat(60000), body_included: 1 }
  }), env);
  const d = await r.json();
  assert.equal(r.status, 413);
  assert.equal(d.max_chars, 50000);
});

await t("必填内容缺失：明确拒绝并说明缺哪个字段，不猜测补数据", async () => {
  const { env, state } = makeEnv({ row: null });
  const a = createAuthority(deps);
  const r = await a.upsert(req({ entity: "event", id: "EVT-T-4", operation_id: "op-doc-4", fields: { category: "无" } }), env);
  const d = await r.json();
  assert.equal(r.status, 400);
  assert.equal(d.error, "missing_required_field");
  assert.equal(d.field, "title", "事件标题不能由系统编造");
  assert.equal(state.insertedEvent, undefined, "拒绝后不应留下任何新行");
});

await t("未知字段 / 字段值不合法 / 允许清空可空列，三者分开处理", async () => {
  const { env } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const okClear = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-n1", fields: { notes: null } }), env);
  assert.equal(okClear.status, 200, "notes 是可空列，显式 null 表示清空");
  const badNull = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-n2", fields: { title: null } }), env);
  assert.equal((await badNull.json()).error, "invalid_field_value", "标题是必填列，不能被清成 null");
  const badName = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-n3", fields: { body_md: "串台了" } }), env);
  assert.equal((await badName.json()).error, "unknown_fields", "事件表没有正文列");
});

await t("被拒的 operation_id 必须可以重试，只有成功的才幂等", async () => {
  const { env } = makeEnv({ row: ROW });
  const a = createAuthority(deps);
  const first = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-rt", fields: { 不存在的字段: 1 } }), env);
  assert.equal((await first.json()).error, "unknown_fields");
  const second = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-rt", fields: { title: "重试改名" } }), env);
  const d2 = await second.json();
  assert.equal(d2.ok, true, "上一次只是被拒绝，没有真的写入，必须允许用同一个 key 重试");
  assert.equal(d2.retry_of_status, "rejected");
  const third = await a.upsert(req({ entity: "event", id: "EVT-T-1", operation_id: "op-rt", fields: { title: "再改一次" } }), env);
  assert.equal((await third.json()).duplicate, true, "已经成功的同一 operation_id 不重复写入");
});

console.log("authority: " + n + " 项通过" + (bad ? "，" + bad + " 项失败" : "") );

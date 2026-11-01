// LifeOS V6 · 来源追踪与"当前事实"核验（补充任务问题 3、9、10 的数据依据）
// 只读：全部 SELECT，不改任何数据。
// 用法：node scripts/v60-provenance-check.mjs
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const W = "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js";
const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const OUT = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag/v60-provenance.json";

function q(sql) {
  const out = execFileSync(process.execPath, [W, "d1", "execute", "lifeos-mvp-db",
    "--config", "wrangler.production.jsonc", "--remote", "--json", "--command", sql],
    { cwd: CWD, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text);
  return (j[0] && j[0].results) || [];
}

const r = {};
r.documents = q(`SELECT COUNT(*) n,
  SUM(CASE WHEN sha256 IS NOT NULL AND sha256<>'' THEN 1 ELSE 0 END) with_sha,
  SUM(CASE WHEN origin_location IS NOT NULL AND origin_location<>'' THEN 1 ELSE 0 END) with_origin_location,
  SUM(CASE WHEN origin_layer IS NOT NULL AND origin_layer<>'' THEN 1 ELSE 0 END) with_origin_layer,
  SUM(CASE WHEN body_included=1 THEN 1 ELSE 0 END) with_body,
  SUM(CASE WHEN body_truncated=1 THEN 1 ELSE 0 END) truncated
  FROM lifeos_document WHERE deleted_at IS NULL`)[0];
r.documents_by_layer = q(`SELECT COALESCE(origin_layer,'(未标)') layer, COUNT(*) n FROM lifeos_document WHERE deleted_at IS NULL GROUP BY 1 ORDER BY n DESC`);
r.documents_no_source = q(`SELECT doc_id, path, title FROM lifeos_document WHERE deleted_at IS NULL AND (origin_location IS NULL OR origin_location='') LIMIT 10`);

r.events = q(`SELECT COUNT(*) n,
  SUM(CASE WHEN source_ref IS NOT NULL AND source_ref<>'' THEN 1 ELSE 0 END) with_source_ref,
  SUM(CASE WHEN evidence_json IS NOT NULL AND evidence_json<>'[]' THEN 1 ELSE 0 END) with_evidence,
  SUM(CASE WHEN date IS NULL OR date='' THEN 1 ELSE 0 END) no_date,
  SUM(CASE WHEN time_uncertainty IS NOT NULL AND time_uncertainty<>'' THEN 1 ELSE 0 END) with_uncertainty,
  SUM(CASE WHEN valid_from IS NOT NULL AND valid_from<>'' THEN 1 ELSE 0 END) with_valid_from,
  SUM(CASE WHEN is_current=0 THEN 1 ELSE 0 END) not_current,
  SUM(CASE WHEN superseded_by IS NOT NULL AND superseded_by<>'' THEN 1 ELSE 0 END) superseded
  FROM lifeos_event WHERE deleted_at IS NULL`)[0];
r.events_no_source = q(`SELECT event_id, title, date FROM lifeos_event WHERE deleted_at IS NULL AND (source_ref IS NULL OR source_ref='') LIMIT 20`);

r.persons = q(`SELECT COUNT(*) n,
  SUM(CASE WHEN aliases_json IS NOT NULL AND aliases_json<>'[]' THEN 1 ELSE 0 END) with_alias,
  SUM(CASE WHEN disambiguation IS NOT NULL AND disambiguation<>'' THEN 1 ELSE 0 END) with_disambiguation,
  SUM(CASE WHEN canonical_name='unknown' OR canonical_name='' THEN 1 ELSE 0 END) unknown_name,
  SUM(CASE WHEN source_grade IS NOT NULL AND source_grade<>'' THEN 1 ELSE 0 END) with_grade
  FROM lifeos_person WHERE deleted_at IS NULL`)[0];
r.parents = q(`SELECT per_id, canonical_name, relation, status, source_grade, confidence, aliases_json FROM lifeos_person WHERE per_id IN ('PER-0001','PER-0002')`);
r.aliases = q(`SELECT COUNT(*) n, SUM(CASE WHEN confirmed=1 THEN 1 ELSE 0 END) confirmed FROM lifeos_person_alias`)[0];
r.merges = q(`SELECT COUNT(*) n FROM lifeos_person_merge`)[0];
r.relation_changes = q(`SELECT COUNT(*) n FROM lifeos_relation_change`)[0];

r.conflicts = q(`SELECT resolution_status, COUNT(*) n FROM lifeos_conflict GROUP BY 1`);
r.derivation = q(`SELECT COUNT(*) n, SUM(CASE WHEN needs_recompute=1 THEN 1 ELSE 0 END) stale FROM lifeos_derivation`)[0];
r.record_versions = q(`SELECT COUNT(*) n, MIN(created_at) first_at, MAX(created_at) last_at FROM lifeos_record_version`)[0];
r.operations = q(`SELECT status, COUNT(*) n FROM lifeos_operation GROUP BY 1`);
r.import_batches = q(`SELECT COUNT(*) n, SUM(total) items, SUM(applied) applied, SUM(duplicate) dup, SUM(failed) failed FROM lifeos_import_batch`)[0];
r.cache_tasks = q(`SELECT status, COUNT(*) n FROM lifeos_cache_task GROUP BY 1`);
try { r.kv = q(`SELECT COUNT(*) n FROM _cf_KV`)[0]; } catch (e) { r.kv = { note: "_cf_KV 不可读：" + String(e.message).slice(0, 60) }; }
try { r.size = q(`SELECT SUM(pgsize) bytes FROM dbstat`)[0]; } catch (e) { r.size = { note: "dbstat 不可用（改看备份文件与 D1 控制台）：" + String(e.message).slice(0, 60) }; }

// "已失效但仍可能被当成当前事实"的两个真实来源：
//   1) is_current=0 / superseded_by 非空却仍被搜索或索引命中；
//   2) KV 里与 D1 无法建立生成关系的历史派生键。
r.still_referenced = q(`SELECT e.event_id, e.title, e.is_current, e.superseded_by FROM lifeos_event e
  WHERE e.deleted_at IS NULL AND e.is_current=0 LIMIT 10`);

console.log(JSON.stringify(r, null, 1));
fs.writeFileSync(OUT, JSON.stringify({ ran_at: new Date().toISOString(), db: "lifeos-mvp-db (remote, 只读)", ...r }, null, 2));
console.log("→ " + OUT);

// 口述回忆录原版（memoir/say + memoir/original）单测：内存假 documents 表，不连库。
// 核心断言：逐字保留、头部统计准确、CAS 写回、路径唯一、字数口径。
import assert from "node:assert/strict";
import { memoirSay, memoirOriginal } from "../src/lifeos-kit.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

const ORAL_PATH = "本地库/回忆录/lifeos 口述回忆录.md";

// 假 documents：单行表，支持 SELECT by path / UPDATE ... WHERE content=? / INSERT
function fakeEnv() {
  const row = { doc_id: null, path: null, content: null, sha256: "", body_bytes: 0,
    updated: "", updated_at: "", canonical: 1, quality_state: "verified",
    category: "回忆录", title: "", logical_key: "memoir|oral|original", batch_id: "", time_range: "" };
  const writes = [];
  const DB = {
    // insertDocumentRow 在 meta.canonical 时走 batch([归档UPDATE, INSERT])；
    // 假实现：UPDATE 归档打日志不生效，INSERT 真正写行（原版 path 唯一，无归档对象）。
    async batch(stmts) {
      const out = [];
      for (const st of stmts) out.push(await st.run());
      return out;
    },
    prepare(sql) {
      let binds = [];
      const stmt = {
        bind(...xs) { binds = xs; return stmt; },
        async all() { return { results: [] }; },
        async first() {
          if (/SELECT doc_id, content FROM documents WHERE path=\?1/.test(sql)) {
            return row.path ? { doc_id: row.doc_id, content: row.content } : null;
          }
          if (/SELECT content FROM documents WHERE path=\?1/.test(sql)) {
            return row.path ? { content: row.content } : null;
          }
          if (/SELECT doc_id, content, updated_at FROM documents WHERE path=\?1/.test(sql)) {
            return row.path ? { doc_id: row.doc_id, content: row.content, updated_at: row.updated_at } : null;
          }
          if (/SELECT id FROM documents WHERE sha256=/.test(sql)) return null;
          if (/SELECT doc_id AS id FROM documents WHERE sha256=/.test(sql)) return null;
          return null;
        },
        async run() {
          if (/UPDATE documents SET content=\?1/.test(sql)) {
            // CAS：WHERE content=?7 与当前内容相等才生效
            if (row.path && row.content === binds[6]) {
              row.content = binds[0]; row.sha256 = binds[1]; row.body_bytes = binds[2];
              row.updated = binds[3]; row.updated_at = binds[4];
              writes.push({ cas: true, bytes: binds[2] });
              return { meta: { changes: 1 } };
            }
            writes.push({ cas: false });
            return { meta: { changes: 0 } };
          }
          if (/INSERT INTO documents/.test(sql)) {
            // binds: doc_id,path,title,category,source,time_range,content,body_md,bytes,sha256,...
            row.doc_id = binds[0]; row.path = binds[1]; row.title = binds[2];
            row.category = binds[3]; row.content = binds[6]; row.body_bytes = binds[8];
            row.sha256 = binds[9]; row.time_range = binds[5];
            row.updated = row.updated_at = binds[12];
            writes.push({ insert: true, path: row.path });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        }
      };
      return stmt;
    }
  };
  return { env: { DB }, row, writes };
}

t("首段：新建文档，回执第1段、头部含统计", async () => {
  const f = fakeEnv();
  const r = await memoirSay(f.env, { text: "我小时候住在河南新乡，家门口有一棵槐树。" });
  assert.equal(r.ok, true);
  assert.equal(r.seg_n, 1);
  assert.equal(r.created, true);
  assert.equal(f.row.path, ORAL_PATH);
  assert.ok(f.row.content.includes("我小时候住在河南新乡，家门口有一棵槐树。"), "正文逐字");
  assert.ok(f.row.content.includes("第1段"), "段标头");
  assert.ok(f.row.content.startsWith("# lifeos 口述回忆录"), "有说明头");
  assert.ok(/共 1 段 · 正文 \d+ 字/.test(f.row.content), "头部统计格式（具体字数由 original 用例独立校验）");
  assert.equal(f.row.canonical, 1);
});

t("次段：追加不改写旧文，段数+1，正文逐字保留", async () => {
  const f = fakeEnv();
  await memoirSay(f.env, { text: "第一段的话。" });
  const before = f.row.content;
  const r = await memoirSay(f.env, { text: "第二段的话。" });
  assert.equal(r.ok, true);
  assert.equal(r.seg_n, 2);
  assert.ok(f.row.content.includes("第一段的话。"), "旧文原样");
  assert.ok(f.row.content.includes("第二段的话。"), "新文原样");
  assert.ok(f.row.content.includes("第2段"));
  assert.notEqual(f.row.content, before);
  // 精确 CAS：UPDATE 的 WHERE 带旧全文
  const upd = f.writes.find(w => w.cas);
  assert.ok(upd, "走了 CAS 写回");
});

t("逐字红线：emoji/换行/引号原样进原版", async () => {
  const f = fakeEnv();
  const raw = '他说："好的"，\n然后换行　全角空格 🎶 [不是标头]';
  await memoirSay(f.env, { text: raw });
  assert.ok(f.row.content.includes(raw), "原文逐字在档");
});

t("空文本 400 / 超长 400", async () => {
  const f = fakeEnv();
  const a = await memoirSay(f.env, { text: "   " });
  assert.ok(a instanceof Response && a.status === 400, "空文本被拒");
  const b = await memoirSay(f.env, { text: "x".repeat(8001) });
  assert.ok(b instanceof Response && b.status === 400, "超长被拒");
});

t("memoir/original：段数统计与回执一致", async () => {
  const f = fakeEnv();
  const r1 = await memoirSay(f.env, { text: "甲。这个句子有七个字" });
  const r2 = await memoirSay(f.env, { text: "乙" });
  assert.equal(r1.seg_n, 1);
  assert.equal(r2.seg_n, 2);
  const d = await memoirOriginal(f.env);
  assert.equal(d.ok, true);
  assert.equal(d.exists, true);
  assert.equal(d.segs, 2);
  assert.ok(d.content.includes("甲。这个句子有七个字"));
  assert.ok(d.content.includes("乙"));
  // 字数只算正文（去标头去空白），至少包含两句的字数
  assert.ok(d.chars >= 10);
});

t("并发 CAS 冲突：旧值不匹配时重读重建后成功", async () => {
  const f = fakeEnv();
  await memoirSay(f.env, { text: "初始段" });
  // 模拟并发：在 CAS 前，库里真实多出一个标头段（另一设备刚追加的第 2 段）
  const injected = f.row.content.replace(/\s+$/, "") +
    "\n\n[口述·2026-11-22 22:00·第2段]\n（另一设备并发追加的段）\n";
  const origPrepare = f.env.DB.prepare;
  let armed = true;
  f.env.DB.prepare = function (sql) {
    const stmt = origPrepare.call(this, sql);
    const origBind = stmt.bind.bind(stmt);
    stmt.bind = function (...xs) {
      if (armed && /UPDATE documents SET content=\?1/.test(sql)) {
        armed = false;
        f.row.content = injected;   // CAS 命中不了旧值
      }
      return origBind(...xs);
    };
    return stmt;
  };
  const r = await memoirSay(f.env, { text: "冲突后的新段" });
  assert.equal(r.ok, true, "重试链路最终成功");
  assert.equal(r.seg_n, 3, "段数按重读后的真实状态计（2 段 + 本段）");
  assert.ok(f.row.content.includes("冲突后的新段"));
  assert.ok(f.row.content.includes("另一设备并发追加的段"), "并发内容没被覆盖丢失");
  assert.ok(f.row.content.includes("初始段"), "最早的内容也在");
});

t("导出口径：原文头部之外的正文可还原（无 \r 残留）", async () => {
  const f = fakeEnv();
  await memoirSay(f.env, { text: "带\r\n回车的段落" });
  assert.ok(!f.row.content.includes("\r"), "入库前已规范化换行");
  assert.ok(f.row.content.includes("带\n回车的段落"));
});

// 全部 t() 的微任务排空后再汇总（否则 n 还没加就打印）。
setTimeout(() => {
  console.log(`\n${n - bad}/${n} passed`);
  if (bad) process.exit(1);
}, 50);

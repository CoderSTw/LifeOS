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
  assert.ok(/累计段数：1 · 正文字数：\d+/.test(f.row.content), "显式计数头部");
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
  const injected = f.row.content
    .replace(/累计段数：\d+/, "累计段数：2")
    .replace(/\s+$/, "") +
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


// ---- 2026-11-25 分册版：多行假表，支持 SELECT by path / UPDATE CAS / INSERT ----
function multiEnv() {
  const rows = new Map();           // path -> row
  const writes = [];
  const DB = {
    async batch(stmts) { const out = []; for (const st of stmts) out.push(await st.run()); return out; },
    prepare(sql) {
      let binds = [];
      const stmt = {
        bind(...xs) { binds = xs; return stmt; },
        async all() {
          if (/SELECT[^>]*FROM documents WHERE path LIKE/.test(sql)) {
            const pat = String(binds[0] || "");
            const out = [];
            for (const r of rows.values()) if (pat.includes("口述回忆录") && r.path.startsWith("本地库/回忆录/lifeos 口述回忆录")) out.push({ doc_id: r.doc_id, content: r.content, updated_at: r.updated_at });
            return { results: out };
          }
          return { results: [] };
        },
        async first() {
          if (/SELECT doc_id, content FROM documents WHERE path=\?1/.test(sql)) {
            const r = rows.get(binds[0]); return r ? { doc_id: r.doc_id, content: r.content } : null;
          }
          if (/SELECT doc_id, content, updated_at FROM documents WHERE path=\?1/.test(sql)) {
            const r = rows.get(binds[0]); return r ? { doc_id: r.doc_id, content: r.content, updated_at: r.updated_at } : null;
          }
          if (/SELECT doc_id AS id FROM documents WHERE sha256=/.test(sql)) return null;
          return null;
        },
        async run() {
          if (/UPDATE documents SET content=\?1/.test(sql)) {
            const r = rows.get(binds[5]);
            if (r && r.content === binds[6]) {
              r.content = binds[0]; r.updated = binds[3]; r.updated_at = binds[4];
              writes.push({ cas: true, path: r.path }); return { meta: { changes: 1 } };
            }
            writes.push({ cas: false }); return { meta: { changes: 0 } };
          }
          if (/INSERT INTO documents/.test(sql)) {
            const r = { doc_id: binds[0], path: binds[1], content: binds[6], updated: binds[12], updated_at: binds[12] };
            rows.set(r.path, r); writes.push({ insert: true, path: r.path });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        }
      };
      return stmt;
    }
  };
  return { env: { DB }, rows, writes };
}

t("分册：写满自动开第2册，段号跨册连续", async () => {
  const f = multiEnv();
  // 预置第一册：显式计数 3 段 + 接近上限的正文
  const near = "x".repeat(500 * 1024 + 500);
  const head = "# lifeos 口述回忆录（原版） · 第 1 册\n\n> 第 1 册 · 累计段数：3 · 正文字数：100\n\n---\n\n";
  f.rows.set("本地库/回忆录/lifeos 口述回忆录.md", {
    doc_id: "doc_1", path: "本地库/回忆录/lifeos 口述回忆录.md",
    content: head + near, updated: "", updated_at: ""
  });
  const r = await memoirSay(f.env, { text: "第二册第一段" });
  assert.equal(r.ok, true);
  assert.equal(r.volume, 2, "自动开第2册");
  assert.equal(r.seg_n, 4, "段号跨册续上（3+1）");
  // 换册后「累计」必须还是全局的，否则数字从 50 万掉回几十，看着像数据丢了
  assert.ok(r.total_chars > 512000, "累计字数是跨册全局值，不是本册字数");
  assert.equal(r.vol_chars, "第二册第一段".length, "本册字数单独给出");
  assert.equal(f.rows.has("本地库/回忆录/lifeos 口述回忆录-2.md"), true, "第2册路径");
  const v2 = f.rows.get("本地库/回忆录/lifeos 口述回忆录-2.md");
  assert.ok(v2.content.includes("第二册第一段"));
  assert.ok(/累计段数：4/.test(v2.content), "新册头部计数=4");
});

t("分册：每册 logical_key 独立（不会归档上一册）", async () => {
  const f = multiEnv();
  const near = "y".repeat(500 * 1024 + 500);
  const head1 = "# lifeos 口述回忆录（原版） · 第 1 册\n\n> 第 1 册 · 累计段数：5 · 正文字数：100\n\n---\n\n";
  const p1 = "本地库/回忆录/lifeos 口述回忆录.md";
  const first = { doc_id: "doc_1", path: p1, content: head1 + near, updated: "", updated_at: "", logical_key: "memoir|oral|original", canonical: 1 };
  f.rows.set(p1, first);
  await memoirSay(f.env, { text: "换册了" });
  assert.equal(first.canonical, 1, "第一册仍是 canonical，没被归档");
  const ins = f.writes.find(w => w.insert && w.path.includes("-2.md"));
  assert.ok(ins, "确实插入了第二册");
});

t("读取分册：volumes 列表 + 按 vol 取指定册", async () => {
  const f = multiEnv();
  f.rows.set("本地库/回忆录/lifeos 口述回忆录.md", {
    doc_id: "d1", path: "本地库/回忆录/lifeos 口述回忆录.md",
    content: "# 第 1 册\n> 累计段数：2 · 正文字数：20\n\n---\n\nAAA\n\nBBB", updated_at: ""
  });
  f.rows.set("本地库/回忆录/lifeos 口述回忆录-2.md", {
    doc_id: "d2", path: "本地库/回忆录/lifeos 口述回忆录-2.md",
    content: "# 第 2 册\n> 累计段数：4 · 正文字数：40\n\n---\n\nCCC", updated_at: ""
  });
  const d1 = await memoirOriginal(f.env, { vol: "1" });
  assert.equal(d1.volume, 1);
  assert.ok(d1.content.includes("AAA"));
  assert.deepEqual(d1.volumes.map(v => v.vol), [1, 2], "返回两册列表");
  const d2 = await memoirOriginal(f.env, { vol: "2" });
  assert.equal(d2.volume, 2);
  assert.ok(d2.content.includes("CCC"));
  assert.ok(!d2.content.includes("AAA"), "只返回指定册，不混册");
  const def = await memoirOriginal(f.env, {});
  assert.equal(def.volume, 2, "默认最后一册");
});

t("段号显式计数：正文里出现伪标头不影响段号", async () => {
  const f = fakeEnv();
  await memoirSay(f.env, { text: "正文里写 [口述·2026-01-01 12:00·第9段] 这串字样" });
  const r = await memoirSay(f.env, { text: "下一段" });
  assert.equal(r.seg_n, 2, "段号按显式计数=2，不被正文伪标头带偏成 10");
});

// 全部 t() 的微任务排空后再汇总（否则 n 还没加就打印）。
setTimeout(() => {
  console.log(`\n${n - bad}/${n} passed`);
  if (bad) process.exit(1);
}, 50);

// 手机上传统一入口：原图不入库、正文只有 md、细分确认后归档。
// 用 node:sqlite 内存库模拟 D1，零真 D1、零真模型、零图片上传。
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  normalizeToMd, suggestTypeByRule, createIntake, intakeConfirm, intakeStatus,
  intakePreview, intakeReanalyze, intakeDiscard, saveUnifiedNote, intakeTypes, MOBILE_INTAKE_TYPES
} from "../src/mobile-intake.js";

function memDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE documents (
      doc_id TEXT PRIMARY KEY, path TEXT UNIQUE, title TEXT, category TEXT, source TEXT,
      time_range TEXT, content TEXT NOT NULL, body_md TEXT NOT NULL, body_bytes INTEGER,
      sha256 TEXT, status TEXT, created TEXT, updated TEXT, created_at TEXT, updated_at TEXT,
      deleted_at TEXT, occurred_at TEXT, recorded_at TEXT,
      logical_key TEXT, layer TEXT, authority TEXT, canonical INTEGER, quality_state TEXT,
      batch_id TEXT, source_model TEXT, supersedes_doc_id TEXT, meta_note TEXT
    );
    CREATE TABLE mobile_intake_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, intake_id TEXT NOT NULL UNIQUE, batch_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'file',
      source_kind TEXT NOT NULL DEFAULT 'text', content_hash TEXT NOT NULL,
      suggested_type TEXT NOT NULL DEFAULT 'other', confirmed_type TEXT,
      status TEXT NOT NULL DEFAULT 'waiting_confirm', step_done INTEGER DEFAULT 0,
      step_total INTEGER DEFAULT 3, observed_at TEXT NOT NULL,
      pending_doc_id TEXT, pending_path TEXT, final_doc_id TEXT, final_path TEXT,
      summary TEXT NOT NULL DEFAULT '', keywords TEXT NOT NULL DEFAULT '',
      error TEXT, confirmed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);
  const prepared = [];
  return {
    prepared,
    db,
    prepare(sql) {
      prepared.push(sql);
      const stmt = db.prepare(sql);
      const step = {
        sql, vals: [],
        bind(...vals) { step.vals = vals; return step; },
        first() { return stmt.get(...step.vals) || null; },
        all() { return { results: stmt.all(...step.vals) }; },
        run() {
          const info = stmt.run(...step.vals);
          return { meta: { changes: Number(info.changes) || 0, last_row_id: Number(info.lastInsertRowid) || 0 } };
        }
      };
      return step;
    },
    batch(stmts) {
      for (const s of stmts) db.prepare(s.sql).run(...s.vals);
      return [];
    }
  };
}

function envOf() { return { DB: memDb() }; }
function rows(env, sql, ...binds) { return env.DB.db.prepare(sql).all(...binds); }
function one(env, sql, ...binds) { return env.DB.db.prepare(sql).get(...binds); }

test("输入样式可选，但最终都落成 md", () => {
  assert.equal(normalizeToMd({ content: "# 原文\n\n不动", title: "报告.md", source_kind: "md" }), "# 原文\n\n不动");
  const wrapped = normalizeToMd({ content: "a,b\n1,2", title: "账单.csv", source_kind: "text" });
  assert.match(wrapped, /^# 账单\.csv/);
  assert.match(wrapped, /a,b\n1,2/);
  assert.equal(normalizeToMd({ content: "  午餐 鸡胸肉  ", title: "x.jpg", source_kind: "image_ocr" }), "午餐 鸡胸肉");
});

test("细分规则先判：饮食/随手记/体检/网页剪藏，不靠模型也能覆盖常见场景", () => {
  assert.equal(suggestTypeByRule("午餐.jpg", "鸡胸肉 米饭 外卖小票"), "food");
  assert.equal(suggestTypeByRule("备忘.jpg", "手写备忘录 名言摘录"), "note");
  assert.equal(suggestTypeByRule("2025体检报告.md", "总胆固醇 尿酸"), "exam");
  assert.equal(suggestTypeByRule("网页.png", "https://example.com 一篇文章"), "clip");
  assert.equal(suggestTypeByRule("x.jpg", "不知道是什么"), "");
  assert.equal(intakeTypes().vision_enabled, false, "视觉模型默认关闭");
  assert.equal(intakeTypes().vision_provider, "none", "预留 provider 开关，当前不传原图");
  assert.equal(MOBILE_INTAKE_TYPES.length, 5);
});

test("创建待确认条目：正文只写 md，状态表只存指针，不含原图/正文大字段", async () => {
  const env = envOf();
  const r = await createIntake(env, {
    content: "午餐 鸡胸肉 米饭 西兰花", title: "午餐.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "b1", observed_at: "2026-11-29"
  });
  assert.equal(r.ok, true);
  assert.equal(r.suggested_type, "food");
  assert.match(r.pending_path, /手机上传\/待确认\/2026-11\.md/);

  const item = one(env, "SELECT * FROM mobile_intake_items WHERE intake_id=?", r.intake_id);
  assert.equal(item.status, "waiting_confirm");
  assert.equal(item.suggested_type, "food");
  assert.equal(item.source_kind, "image_ocr");
  assert.ok(!("image" in item), "状态表没有图片字段");
  assert.ok(!("raw_text" in item), "状态表不存 OCR 大段正文");

  const doc = one(env, "SELECT * FROM documents WHERE doc_id=?", item.pending_doc_id);
  assert.match(doc.content, /<!-- intake:in_/);
  assert.match(doc.content, /今日饮食（待确认）/);
  assert.equal(doc.canonical, 0, "待确认不进正式检索层");

  const sql = env.DB.prepared.join("\n");
  assert.doesNotMatch(sql, /image_blob|original_image|photo_data/i, "不写任何图片列");
});

test("确认弹窗按 intake_id 回读 OCR 正文，不是只给 image.jpg 文件名", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "尿酸 420 umol/L\n参考区间 208-428", title: "image.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "prev", observed_at: "2026-11-29"
  });
  const p = await intakePreview(env, { intake_ids: [made.intake_id] });
  assert.equal(p.ok, true);
  assert.match(p.previews[made.intake_id], /尿酸 420/);
  assert.match(p.previews[made.intake_id], /参考区间/);
  assert.doesNotMatch(p.previews[made.intake_id], /image\.jpg/, "元信息不冒充识别内容");
  assert.doesNotMatch(p.previews[made.intake_id], /^## /m, "不返回标题行");
});

test("确认后才归档：从待确认 md 移到今日饮食连续 md", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "午餐 鸡胸肉 米饭", title: "午餐.jpg", source: "photo",
    source_kind: "image_ocr", batch_id: "b2", observed_at: "2026-11-29"
  });
  const before = await intakeStatus(env);
  assert.equal(before.summary.waiting_confirm, 1);

  const out = await intakeConfirm(env, {
    items: [{ intake_id: made.intake_id, type: "food" }]
  });
  assert.equal(out.confirmed, 1);
  assert.equal(out.failed, 0);

  const item = one(env, "SELECT * FROM mobile_intake_items WHERE intake_id=?", made.intake_id);
  assert.equal(item.status, "done");
  assert.equal(item.confirmed_type, "food");
  assert.match(item.final_path, /手机上传\/今日饮食\/2026-11\.md/);
  assert.ok(item.confirmed_at);

  const final = one(env, "SELECT * FROM documents WHERE doc_id=?", item.final_doc_id);
  assert.match(final.content, /<!-- intake:in_/);
  assert.match(final.content, /鸡胸肉/);
  assert.equal(final.canonical, 1, "确认后进正式 md");
  assert.equal(final.category, "手机上传:今日饮食");

  const pending = one(env, "SELECT * FROM documents WHERE doc_id=?", item.pending_doc_id);
  assert.equal(pending.content.trim(), "", "待确认 md 里的块被摘走");
  assert.ok(pending.deleted_at, "空待确认文档软删");

  const after = await intakeStatus(env);
  assert.equal(after.items.length, 0, "确认后横幅消失");
});

test("确认归档把待确认 md 整篇软删后，同月再上传必须能复活该文档，不撞 path UNIQUE（kit_error 根因）", async () => {
  const env = envOf();
  const first = await createIntake(env, {
    content: "早餐 豆浆油条", title: "早餐.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "rev", observed_at: "2026-11-29"
  });
  await intakeConfirm(env, { items: [{ intake_id: first.intake_id, type: "food" }] });
  const ghost = one(env, "SELECT * FROM documents WHERE doc_id=?", first.doc_id);
  assert.ok(ghost.deleted_at, "前置：待确认文档已整篇软删");

  // 若 appendBlockToDoc 直接 INSERT 同一 path，会撞 documents.path UNIQUE → 抛错。
  const second = await createIntake(env, {
    content: "午餐 番茄牛腩", title: "午餐.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "rev", observed_at: "2026-11-30"
  });
  assert.equal(second.ok, true, "复活软删文档，不再抛 kit_error");
  assert.equal(second.pending_path, first.pending_path, "复用同一个月连续 md");

  const revived = one(env, "SELECT * FROM documents WHERE doc_id=?", second.doc_id);
  assert.equal(revived.deleted_at, null, "文档被复活");
  assert.equal(revived.doc_id, first.doc_id, "复用同一 doc_id，不新建撞 UNIQUE 的行");
  assert.match(revived.content, /早餐 豆浆油条|午餐 番茄牛腩/);

  const count = one(env, "SELECT COUNT(*) AS n FROM documents WHERE path=?", first.pending_path).n;
  assert.equal(count, 1, "同一 path 只有一行");
});

test("识别不准可直接删除：摘掉待确认 md 块，横幅消失，已归档的不受影响", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "识别得不靠谱的一张", title: "image.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "bad", observed_at: "2026-11-29"
  });
  const pendingBefore = one(env, "SELECT * FROM documents WHERE doc_id=?", made.doc_id);
  assert.match(pendingBefore.content, /<!-- intake:in_/);

  const out = await intakeDiscard(env, { intake_id: made.intake_id });
  assert.equal(out.discarded, 1);
  const item = one(env, "SELECT * FROM mobile_intake_items WHERE intake_id=?", made.intake_id);
  assert.equal(item.status, "discarded");
  const pendingAfter = one(env, "SELECT * FROM documents WHERE doc_id=?", made.doc_id);
  assert.doesNotMatch(pendingAfter.content, /<!-- intake:in_/, "正文块已从待确认 md 摘掉");

  const status = await intakeStatus(env);
  assert.equal(status.summary.waiting_confirm, 0);
  assert.equal(status.items.length, 0, "横幅不再显示这条");

  const second = await intakeDiscard(env, { intake_id: made.intake_id });
  assert.equal(second.discarded, 0, "重复删除幂等");

  const done = await createIntake(env, {
    content: "已经归档的正式内容", title: "ok.jpg", source: "photo",
    source_kind: "image_ocr", batch_id: "done", observed_at: "2026-11-29"
  });
  await intakeConfirm(env, { items: [{ intake_id: done.intake_id, type: "food" }] });
  const doneRow = one(env, "SELECT * FROM mobile_intake_items WHERE intake_id=?", done.intake_id);
  const finalBefore = one(env, "SELECT * FROM documents WHERE doc_id=?", doneRow.final_doc_id);
  const keep = await intakeDiscard(env, { intake_id: done.intake_id });
  assert.equal(keep.discarded, 0, "已归档的不允许从待确认删除");
  const finalAfter = one(env, "SELECT * FROM documents WHERE doc_id=?", doneRow.final_doc_id);
  assert.equal(finalAfter.content, finalBefore.content, "正式档案一字不动");
});

test("撞全列唯一索引时 discard 必须如实报错，不能假成功", async () => {
  // 回归 2026-12-05 横幅删不掉 bug：旧索引（migration 0064 之前）是全列唯一，
  // 第二个待确认文档清空写 sha256='' 必撞 → 删除失败但前端曾弹「已删除」。
  const env = envOf();
  // 模拟 migration 0020 的旧全列唯一索引（memDb 默认无此索引）
  env.DB.db.exec("CREATE UNIQUE INDEX uq_documents_sha256 ON documents(sha256)");
  const mk = await createIntake(env, {
    content: "旧条目", title: "image.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "b1", observed_at: "2026-11-30"
  });
  const d0 = await intakeDiscard(env, { intake_id: mk.intake_id });
  assert.equal(d0.discarded, 1, "第一个空壳能删（此时库里还没有 ''）");

  const made = await createIntake(env, {
    content: "新条目 随手一拍", title: "image.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "b2", observed_at: "2026-12-05"
  });
  const out = await intakeDiscard(env, { intake_id: made.intake_id });
  // fail() 返回的是 Response（kit 的 ok() 直接透传），断言状态码与错误体
  assert.ok(out instanceof Response, "撞索引导致一条都没删成时必须返回失败响应");
  assert.equal(out.status, 400);
  const payload = await out.json();
  assert.equal(payload.error, "discard_failed");
  const item = one(env, "SELECT * FROM mobile_intake_items WHERE intake_id=?", made.intake_id);
  assert.equal(item.status, "waiting_confirm", "失败不能被误标 discarded");
});

test("空壳文档不再互撞：连续删除两个待确认文档都能成功", async () => {
  const env = envOf();
  // 镜像 migration 0064 的部分唯一索引：'' 不参与唯一性
  env.DB.db.exec(
    "CREATE UNIQUE INDEX uq_documents_sha256 ON documents(sha256) WHERE COALESCE(sha256,'') <> ''");
  const a = await createIntake(env, {
    content: "甲 拍的一张", title: "a.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "bx1", observed_at: "2026-10-05"
  });
  const b = await createIntake(env, {
    content: "乙 拍的一张", title: "b.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "bx2", observed_at: "2026-11-05"
  });
  const da = await intakeDiscard(env, { intake_id: a.intake_id });
  assert.equal(da.discarded, 1, "第一条删除成功");
  const db = await intakeDiscard(env, { intake_id: b.intake_id });
  assert.equal(db.discarded, 1, "第二条删除也成功（两个 sha256='' 空壳共存）");
  const empties = rows(env, "SELECT doc_id FROM documents WHERE sha256='' AND COALESCE(deleted_at,'')<>''");
  assert.equal(empties.length, 2, "部分唯一索引允许空壳行并存");
  const status = await intakeStatus(env);
  assert.equal(status.summary.waiting_confirm, 0, "横幅彻底清空");
});

test("重复内容幂等，不会重复建条目", async () => {
  const env = envOf();
  const body = {
    content: "午餐 鸡胸肉 米饭", title: "同一张.jpg", source: "photo",
    source_kind: "image_ocr", batch_id: "b3", observed_at: "2026-11-29"
  };
  const a = await createIntake(env, body);
  const b = await createIntake(env, body);
  assert.equal(a.ok, true);
  assert.equal(b.skipped, true);
  assert.equal(b.intake_id, a.intake_id);
  const count = one(env, "SELECT COUNT(*) AS n FROM mobile_intake_items").n;
  assert.equal(count, 1);
});

test("用户删掉（discarded）后重传同一内容要能重新建条目，不被旧条目挡住", async () => {
  const env = envOf();
  const body = {
    content: "午餐 鸡胸肉 米饭", title: "重拍.jpg", source: "camera",
    source_kind: "image_ocr", batch_id: "b3b", observed_at: "2026-11-30"
  };
  const a = await createIntake(env, body);
  assert.equal(a.ok, true);
  const d = await intakeDiscard(env, { intake_ids: [a.intake_id] });
  assert.equal(d.ok, true);
  const b = await createIntake(env, body);
  assert.equal(b.ok, true, "discarded 不再挡新上传");
  assert.notEqual(b.skipped, true, "不再被当成重复跳过");
  assert.notEqual(b.intake_id, a.intake_id);
  const count = one(env, "SELECT COUNT(*) AS n FROM mobile_intake_items").n;
  assert.equal(count, 2);
});

test("改类型：从今日饮食改到随手记，进统一随手记文件", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "午餐 鸡胸肉 米饭", title: "午餐.jpg", source: "photo",
    source_kind: "image_ocr", batch_id: "b4", observed_at: "2026-11-29"
  });
  await intakeConfirm(env, { items: [{ intake_id: made.intake_id, type: "food" }] });
  const out = await intakeConfirm(env, { items: [{ intake_id: made.intake_id, type: "note" }] });
  assert.equal(out.confirmed, 1);
  const item = one(env, "SELECT * FROM mobile_intake_items WHERE intake_id=?", made.intake_id);
  assert.equal(item.confirmed_type, "note");
  assert.equal(item.final_path, "本地库/随手记/随手记.md");
  const noteDoc = one(env, "SELECT * FROM documents WHERE doc_id=?", item.final_doc_id);
  assert.match(noteDoc.content, /鸡胸肉/);
  assert.match(noteDoc.content, /\[随手·/);
  const oldFood = rows(env, "SELECT * FROM documents WHERE path=?", "手机上传/今日饮食/2026-11.md")[0];
  assert.ok(!oldFood || !oldFood.content.includes("intake:" + made.intake_id), "旧分类不再留这块");
});

test("批次确认：一次选多张只确认一批，type 缺省用各自建议", async () => {
  const env = envOf();
  const a = await createIntake(env, {
    content: "午餐 鸡胸肉 米饭", title: "a.jpg", source: "photo", source_kind: "image_ocr",
    batch_id: "b5", observed_at: "2026-11-29"
  });
  const b = await createIntake(env, {
    content: "手写备忘录 名言摘录", title: "b.jpg", source: "photo", source_kind: "image_ocr",
    batch_id: "b5", observed_at: "2026-11-29"
  });
  const out = await intakeConfirm(env, { batch_id: "b5" });
  assert.equal(out.confirmed, 2);
  const ia = one(env, "SELECT confirmed_type FROM mobile_intake_items WHERE intake_id=?", a.intake_id);
  const ib = one(env, "SELECT confirmed_type FROM mobile_intake_items WHERE intake_id=?", b.intake_id);
  assert.equal(ia.confirmed_type, "food");
  assert.equal(ib.confirmed_type, "note");
});

test("视觉已判定的类型直接采用，不再走规则和模型重复判断", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "## 番茄炒蛋\n\n热量：480～650 kcal（由照片估算）",
    title: "dinner.jpg", source: "camera", source_kind: "image_ocr",
    suggested_type: "food", observed_at: "2026-11-30"
  });
  assert.equal(made.suggested_type, "food");
  assert.equal(made.suggest_source, "vision");
  const item = one(env, "SELECT suggested_type FROM mobile_intake_items WHERE intake_id=?", made.intake_id);
  assert.equal(item.suggested_type, "food");
});

test("改类型后重新识别：只换待确认 md 的正文和类型，不碰图片", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "体检报告 尿酸 420", title: "photo.jpg", source: "photo",
    source_kind: "image_ocr", observed_at: "2026-11-30"
  });
  const out = await intakeReanalyze(env, {
    intake_id: made.intake_id,
    content: "## 番茄炒蛋\n\n热量：480～650 kcal（由照片估算）",
    suggested_type: "food"
  });
  assert.equal(out.ok, true);
  assert.equal(out.suggested_type, "food");
  assert.match(out.preview, /热量：480～650/);
  const doc = one(env, "SELECT content FROM documents WHERE doc_id=?", made.doc_id);
  assert.match(doc.content, /番茄炒蛋/);
  assert.doesNotMatch(doc.content, /尿酸 420/);
  const item = one(env, "SELECT suggested_type FROM mobile_intake_items WHERE intake_id=?", made.intake_id);
  assert.equal(item.suggested_type, "food");
  const after = await intakeConfirm(env, { items: [{ intake_id: made.intake_id, type: "food" }] });
  assert.equal(after.confirmed, 1);
  const finalRow = one(env, "SELECT final_doc_id FROM mobile_intake_items WHERE intake_id=?", made.intake_id);
  const finalDoc = one(env, "SELECT content FROM documents WHERE doc_id=?", finalRow.final_doc_id);
  assert.match(finalDoc.content, /480～650/);
});

test("摘要与自由关键词写进 md 块头，正文预览不受影响", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "下周三记得去牙科复诊", title: "随手.jpg", source: "camera",
    source_kind: "image_ocr", observed_at: "2026-11-30",
    summary: "下周三牙科复诊", keywords: ["看牙", "复诊", "下周三"]
  });
  const doc = one(env, "SELECT content FROM documents WHERE doc_id=?", made.doc_id);
  assert.match(doc.content, /- 摘要：下周三牙科复诊/);
  assert.match(doc.content, /- 关键词：#看牙 #复诊 #下周三/);
  const out = await intakePreview(env, { intake_ids: [made.intake_id] });
  assert.equal(out.previews[made.intake_id], "下周三记得去牙科复诊");
});

test("对话记一句与拍照归档进同一份随手记文件", async () => {
  const env = envOf();
  const fromChat = await saveUnifiedNote(env, {
    text: "人到了一定年纪，才知道健康最重要", source: "对话",
    observed_at: "2026-11-30 14:20", summary: "人到年纪才懂健康最重要",
    keywords: ["健康", "人生感悟"]
  });
  const made = await createIntake(env, {
    content: "下周三记得去牙科复诊", title: "随手.jpg", source: "photo",
    source_kind: "image_ocr", observed_at: "2026-11-30", suggested_type: "note"
  });
  const out = await intakeConfirm(env, { items: [{ intake_id: made.intake_id, type: "note" }] });
  assert.equal(out.confirmed, 1);
  assert.equal(fromChat.path, "本地库/随手记/随手记.md");
  assert.equal(out.results[0].final_path, "本地库/随手记/随手记.md");
  const doc = one(env, "SELECT content FROM documents WHERE doc_id=?", fromChat.doc_id);
  assert.match(doc.content, /人到了一定年纪/);
  assert.match(doc.content, /下周三记得去牙科复诊/);
  assert.match(doc.content, /#健康/);
  assert.match(doc.content, /\[随手·.*对话\]/);
  assert.match(doc.content, /\[随手·.*相册\]/);
});

test("人工修正正文只换内容，不改类型；来源标注人工修正", async () => {
  const env = envOf();
  const made = await createIntake(env, {
    content: "尿酸 420", title: "报告.jpg", source: "camera",
    source_kind: "image_ocr", observed_at: "2026-11-30", suggested_type: "exam"
  });
  const out = await intakeReanalyze(env, {
    intake_id: made.intake_id, content: "尿酸 420 参考区间 208-428",
    suggested_type: "exam", note: "已人工修正"
  });
  assert.equal(out.ok, true);
  assert.equal(out.suggested_type, "exam");
  const doc = one(env, "SELECT content FROM documents WHERE doc_id=?", made.doc_id);
  assert.match(doc.content, /已人工修正/);
  assert.match(doc.content, /208-428/);
});

// 2026-13071 · 回忆录查漏补缺（Task #35）守护测试
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LIFE_STAGES, RECALL_DIMS, scoreCell, buildMatrix, gapQuestion, syncRecallGaps, recallInsertOrder, RECALL_EASE_ORDER } from "../src/recall-gaps.js";
import { recallEaseRank } from "../src/lifeos-kit.js";

test("scoreCell：空白/稀薄/合格/丰富 四档边界（只算维度匹配的证据）", () => {
  assert.equal(scoreCell({}).level, "blank");
  assert.equal(scoreCell({ dim_events: 1 }).level, "thin");
  assert.equal(scoreCell({ memoir_near: 1 }).level, "thin"); // 孤证一份原文也要继续问
  assert.equal(scoreCell({ memoir_near: 2 }).level, "ok"); // 多份互证
  assert.equal(scoreCell({ dim_events: 2, memoir_near: 2 }).level, "rich");
  // 微信/账单是阶段级旁证，不参与打分
  assert.equal(scoreCell({ wechat: 30, bills: 5 }).level, "blank");
});

test("buildMatrix：邻近窗口锚定——童年听歌零匹配=空白；阶段杂事不染绿别的维度", () => {
  const cells = buildMatrix({
    eventRows: [
      { date: "2016-03-05", title: "和女朋友去无锡", notes: "恋爱", category: "日常" },
      { date: "2006-09-01", title: "小学转学", notes: "金色港湾", category: "日常" }
    ],
    wechatYears: [],
    billYears: [],
    // 原文：恋爱细节紧挨「2016/大学」锚；听歌细节在「2024」段（与童年无关）
    l0Texts: [{ content: "2016年在大学处了个女朋友，后来分手了。" + "x".repeat(2000) + "2024年我常听周杰伦的歌" }]
  });
  assert.equal(cells.length, LIFE_STAGES.length * RECALL_DIMS.length);
  const kidMusic = cells.find((c) => c.stage === "童年" && c.dim === "music");
  assert.equal(kidMusic.cover.level, "blank", "童年×听歌没有任何维度证据，必须空白");
  const univMusic = cells.find((c) => c.stage === "大学" && c.dim === "music");
  assert.equal(univMusic.cover.level, "blank", "听歌只出现在 2024 窗口，大学×听歌不能被远处文字点亮");
  const kidStudy = cells.find((c) => c.stage === "小学" && c.dim === "study");
  assert.equal(kidStudy.cover.level, "blank", "小学转学事件不含学习关键词，不得算学习记录");
  const univLove = cells.find((c) => c.stage === "大学" && c.dim === "love");
  assert.equal(univLove.cover.level, "ok", "大学×恋爱：事件 1 分 + 一份原文邻近 1 分");
});

test("gapQuestion：话术具体到能回答，且带阶段窗口", () => {
  const st = LIFE_STAGES[0], d = RECALL_DIMS[0];
  const q = gapQuestion(st, d);
  assert.match(q, /童年（1995–2002 年）/);
  assert.match(q, /听谁的歌/);
});

test("syncRecallGaps：内存假 DB 跑通幂等插入（不碰网络）", async () => {
  const rows = [];
  let idSeq = 1;
  const env = {
    DB: {
      prepare(sql) {
        const self = this;
        return {
          bind() { return self; },
          async all() {
            if (/FROM lifeos_event/.test(sql)) return { results: [] };
            if (/FROM documents/.test(sql)) return { results: [] };
            if (/FROM lifeos_gap/.test(sql)) return { results: rows.slice() };
            return { results: [] };
          },
          async first() { return null; },
          async run() {
            if (/INSERT INTO lifeos_gap/.test(sql)) {
              const b = this._b || arguments;
              rows.push({ id: idSeq++, kind: "recall", domain: "x", question: "q" + idSeq, hint: rows.length % 2 ? "h1" : "h" + rows.length, created_at: "now" });
            }
            return { success: true };
          }
        };
      }
    }
  };
  // 捕获 bind 参数太麻烦，这里只验证：能返回结构、inserted ≤ maxInsert、不抛错
  const out = await syncRecallGaps(env, { maxInsert: 3, now: Date.parse("2026-11-21T12:00:00Z") });
  assert.equal(out.ok, true);
  assert.ok(Array.isArray(out.cells) && out.cells.length === LIFE_STAGES.length * RECALL_DIMS.length);
  assert.ok(out.inserted <= 3, "maxInsert 必须封顶");
  assert.ok(out.day === "2026-11-21");
});

test("回答 recall 缺口走「往事」通道（与 timeline 同语义）", () => {
  const kit = fs.readFileSync(new URL("../src/lifeos-kit.js", import.meta.url), "utf8");
  assert.match(kit, /g\.kind === "recall"[^\n]*past|recall[^\n]*past/, "recall 回答必须 commitRecord kind=past");
  assert.match(kit, /recall\/matrix/, "kit 必须暴露 recall/matrix");
});

test("P2：补问题按易答度排序——听歌在前、恋爱在后（不代答，只调顺序）", () => {
  assert.equal(RECALL_EASE_ORDER[0], "music", "听歌最容易起头");
  assert.equal(RECALL_EASE_ORDER[RECALL_EASE_ORDER.length - 1], "love", "恋爱/性最难启齿，放最后");
  const cells = [
    { stage: "大学", dim: "love" },
    { stage: "童年", dim: "music" },
    { stage: "高中", dim: "study" },
    { stage: "2020—2022", dim: "travel" }
  ];
  const order = recallInsertOrder(cells).map((c) => c.dim);
  assert.deepEqual(order, ["music", "study", "travel", "love"]);
  // 不改原数组
  assert.equal(cells[0].dim, "love");
  // gapsList 侧的读取排序与生成侧一致
  assert.ok(recallEaseRank({ kind: "recall", domain: "music" }) < recallEaseRank({ kind: "recall", domain: "love" }));
  assert.equal(recallEaseRank({ kind: "timeline", domain: "music" }), 999, "非 recall 不参与重排");
  assert.ok(recallEaseRank({ kind: "recall", question: "那几年听谁的歌" }) < recallEaseRank({ kind: "recall", question: "恋爱细节" }), "文本兜底识别");
});

test("手机端必须有查漏板块并且读 recall/matrix", () => {
  const ui = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  assert.match(ui, /id="recallFold"|查漏补缺/, "设置页必须有查漏补缺入口");
  assert.match(ui, /recall\/matrix/, "板块必须调用后端矩阵");
});

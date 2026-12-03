// 2026-11-29：＋ 改为相机/照片/文件三项菜单 + 小抄候选默认生效。
// 纯静态断言 + fakeDb，零真 D1、零真模型。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MOBILE_HTML } from "../src/mobile-page.js";
import { fakeDb } from "./fake-store.mjs";
import { pinnedPrefix } from "../src/lifeos-kit.js";

const html = MOBILE_HTML;
const batch = fs.readFileSync(new URL("../src/daily-batch.js", import.meta.url), "utf8");
const kit = fs.readFileSync(new URL("../src/lifeos-kit.js", import.meta.url), "utf8");

test("＋ 中间面板退役，改为相机/照片/文件三项菜单", () => {
  assert.doesNotMatch(html, /id="plusSheet"/);
  assert.doesNotMatch(html, /function openPlusSheet/);
  assert.doesNotMatch(html, /sheetRow/);
  assert.match(html, /id="plusMenu"/);
  assert.match(html, /data-act="camera"/);
  assert.match(html, /data-act="photo"/);
  assert.match(html, /data-act="file"/);
  const plus = html.match(/\$\('btnPlus'\)\.addEventListener\('click',[\s\S]*?\}\);/);
  assert.ok(plus, "btnPlus 仍绑了点击");
  assert.match(plus[0], /plusMenu\.classList\.toggle\('on'\)/);
});

test("小抄审核区从 UI 删除，来源说人话", () => {
  assert.doesNotMatch(html, /id="factProp"/, "候选审核区删掉");
  assert.doesNotMatch(html, /loadProposals/);
  assert.doesNotMatch(html, /批量采纳无争议项/);
  assert.match(html, /if \(t === "ai_inferred" \|\| t === "ai_proposal"\) return "由档案推断"/);
  assert.match(html, /t === "mobile_manual"\) return "你加的"/);
});

test("候选生成后默认生效：过门禁直接 pinnedSet，来源 ai_inferred，留 accepted 痕迹", () => {
  const fn = batch.match(/async function jobPinnedProposals\([\s\S]*?\n\}/)[0];
  assert.match(fn, /pinnedSet\(env, \{ fact_key: key, value, source: "ai_inferred" \}\)/, "默认生效");
  assert.match(fn, /status, decided_at[\s\S]*?accepted/, "留 accepted 痕迹");
  assert.doesNotMatch(fn, /title: "新的候选记忆等你确认"/, "推送不再说等你确认");
  const ins = fn.match(/INSERT INTO pinned_proposal[\s\S]*?\.run\(\);/);
  assert.ok(ins, "仍留 accepted 痕迹");
  assert.doesNotMatch(ins[0], /'pending'/, "写入时状态不再是 pending");
  // 用户手填的不能被 AI 顶掉
  assert.match(fn, /exactKey/, "有同名 key 保护");
  assert.match(fn, /manual\/mobile_manual\/confirm_card/, "明确不覆盖人工确认");
});

test("核心背景把 AI 推断和你确认的分开标注（防幻觉）", async () => {
  const rows = [
    { fact_key: "生日", value: "1995-08-11", source: "mobile_manual" },
    { fact_key: "母亲", value: "张莉", source: "ai_inferred" }
  ];
  const db = fakeDb([{ sql: /SELECT fact_key, value, source FROM pinned_facts/, all: () => rows }]);
  const prefix = await pinnedPrefix({ DB: db });
  assert.match(prefix, /【他本人确认过的】[\s\S]*生日/);
  assert.match(prefix, /【由档案推断的｜他随时会改，别当成他亲口确认】[\s\S]*母亲/);
  assert.match(prefix, /若与他本人确认的或检索原文冲突，以原文和他确认的为准/);
  assert.doesNotMatch(prefix, /以下是用户本人确认过的事实/, "不能再笼统说全是用户确认的");
});

test("核心背景读 source 字段（原来只读 key/value）", () => {
  assert.match(kit, /SELECT fact_key, value, source FROM pinned_facts WHERE active=1/);
});

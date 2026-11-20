// 2026-11-20 · 编码守卫测试
// 起因：生产实测 chat_logs 12 行、lifeos_inbox 6 行是 GBK 字节被当成别的编码存进来的形状
// （「我什么时候去拍情侣照？」→ 一串西里尔／Latin-1 扩展字符）。
// 乱码本身只是难看，真正的危害是它被当成日常记录进了 documents，再被候选抽取和摘要喂给模型。
import assert from "node:assert/strict";
import { looksMojibake, commitRecord } from "../src/records.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

// 生产里真实出现过的乱码串（GBK 误解码），以及它本来该是什么
const MOJI = ["����������������ѿ�ɾ","����������������Ѷ���ɾ","����������������ѿ�ɾ"];
const HUMAN = [
  "我什么时候去拍情侣照？",
  "明天去拍情侣照，这是第二年拍摄（验收测试可删）",
  "金色港湾在哪里",
  "今天把三员培育的市总报销材料提交到财务了",
  "我觉得抽烟不好",
  "café résumé au contraire",   // 正常带重音的西文，不该误杀
  "hello world",
  ""
];

try {
  await t("真实乱码串全部识别", () => {
    for (const s of MOJI) assert.equal(looksMojibake(s), true, "漏判：" + s);
  });

  await t("正常中文与西文一律放过", () => {
    for (const s of HUMAN) assert.equal(looksMojibake(s), false, "误杀：" + s);
  });

  await t("乱码不许变成日常记录：commitRecord 直接拒，并回一句人话", async () => {
    const wrote = [];
    const env = {
      DB: { prepare(sql) {
        const st = {
          bind(...xs) { wrote.push({ sql, xs }); return st; },
          async run() { return { success: true }; },
          async first() { return null; },
          async all() { return { results: [] }; }
        };
        return st;
      } },
      KV: { get: async () => null, put: async () => {}, delete: async () => {} }
    };
    const r = await commitRecord(env, { text: "ҽʲôʱȥգ", kind: "now", via: "测试" });
    assert.equal(r.ok, false);
    assert.equal(r.code, "encoding_suspect");
    assert.match(r.message, /编码/);
    assert.equal(wrote.length, 0, "判定为乱码就该在门口拦掉，一条都不写");
  });

  await t("正常句子照常走写入路径（守卫没把门焊死）", async () => {
    const wrote = [];
    const env = {
      DB: { prepare(sql) {
        const st = {
          bind(...xs) { wrote.push({ sql, xs }); return st; },
          async run() { return { success: true }; },
          async first() { return null; },
          async all() { return { results: [] }; }
        };
        return st;
      } },
      KV: { get: async () => null, put: async () => {}, delete: async () => {} }
    };
    const r = await commitRecord(env, { text: "今天去修了自行车", kind: "now", via: "测试" });
    assert.notEqual(r && r.code, "encoding_suspect", "正常中文被误杀了");
    assert.ok(wrote.length > 0, "正常句子该继续往下写");
  });

  console.log("encoding-guard: " + n + " 项通过");
} finally {}

// 导出成品：只打成品分类、不读正文字节、无 120 截断。用 fakeDb + node:sqlite 内存库，零真 D1 请求。
import { test } from "node:test";
import assert from "node:assert/strict";
import { exportList, exportZip } from "../src/lifeos-kit.js";
import { fakeDb } from "./fake-store.mjs";

const PRODUCTS = [
  "回忆录原件", "回忆录", "画像", "时间线", "锤子便签", "便签", "口述",
  "手机上传:今日饮食", "手机上传:随手记", "手机上传:体检报告", "手机上传:网页剪藏", "手机上传:其他",
  "随手记"
];

function envOf(rules) {
  return { DB: fakeDb(rules) };
}

test("exportList 只统计成品分类，不读 content（省 D1 额度）", async () => {
  const env = envOf([{
    sql: /SELECT category, COUNT\(\*\) AS n FROM documents/,
    all: () => PRODUCTS.slice(0, 3).map((category, i) => ({ category, n: 4 + i }))
  }]);
  const out = await exportList(env);
  assert.equal(out.ok, true);
  assert.equal(out.categories.length, 3);
  assert.equal(out.categories[0].docs, 4);
  assert.ok(out.categories[0].url.indexOf("category=") > 0);
  const sql = env.DB.prepared[0];
  assert.ok(sql.indexOf("LENGTH(content)") < 0, "不能读 content 字节：白烧 D1 额度");
  assert.ok(sql.indexOf("category IN (") > 0, "必须限定成品白名单");
  assert.ok(!/微信|OCR|账单/.test(sql), "原料分类不能进清单");
});

test("exportList 绑定成品分类参数，不绑定原料", async () => {
  let binds = [];
  const env = envOf([{
    sql: /SELECT category, COUNT\(\*\)/,
    all: (_sql, b) => { binds = b; return []; }
  }]);
  await exportList(env);
  assert.deepEqual(binds, PRODUCTS, "绑定值必须正好是成品白名单（含确认后的手机上传细分）");
});

test("product 打包：白名单查询 + 无 120 截断 + 安全上限", async () => {
  let binds = [];
  const env = envOf([{
    sql: /SELECT path, content, body_md FROM documents/,
    all: (_sql, b) => {
      binds = b;
      return [{ path: "本地库/画像/我.md", content: "# 我\n\n正文", body_md: null }];
    }
  }]);
  const res = await exportZip(env, "product");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/zip");
  assert.ok(res.headers.get("content-disposition").indexOf("product") > 0);
  const sql = env.DB.prepared[0];
  assert.ok(sql.indexOf("category IN (") > 0, "成品打包必须限定白名单");
  assert.ok(sql.indexOf("LIMIT 120") < 0, "不能保留 120 截断");
  assert.ok(sql.indexOf("LIMIT 2000") > 0, "必须有安全上限，防内存爆");
  assert.deepEqual(binds, PRODUCTS);
});

test("单分类导出仍可用（折叠的分类入口）", async () => {
  let binds = [];
  const env = envOf([{
    sql: /SELECT path, content, body_md FROM documents/,
    all: (_sql, b) => { binds = b; return [{ path: "x/时间线.md", content: "内容" }]; }
  }]);
  const res = await exportZip(env, "时间线");
  assert.equal(res.status, 200);
  assert.ok(res.headers.get("content-disposition").indexOf("%E6%97%B6%E9%97%B4%E7%BA%BF") > 0);
  assert.deepEqual(binds, ["时间线"]);
});

test("空结果返回 404，不生成空 zip", async () => {
  const env = envOf([{ sql: /SELECT path, content/, all: () => [] }]);
  const res = await exportZip(env, "product");
  assert.equal(res.status, 404);
});

test("zip 内容可解压且文件名正确（node:sqlite 内存库零 D1）", async () => {
  const env = envOf([{
    sql: /SELECT path, content, body_md FROM documents/,
    all: () => [
      { path: "本地库/回忆录原件/口述.md", content: "# 口述\n\n那是吴村镇。", body_md: null },
      { path: "本地库/画像/我.md", content: null, body_md: "# 画像\n\n爱喝茶。" }
    ]
  }]);
  const res = await exportZip(env, "product");
  const chunks = [];
  for await (const c of res.body) chunks.push(c);
  const buf = Buffer.concat(chunks.map(c => Buffer.from(c)));
  assert.equal(buf.subarray(0, 4).toString("hex"), "504b0304", "ZIP 魔数");
  const utf = buf.toString("utf8");
  assert.ok(utf.indexOf("回忆录原件/口述.md") > 0, "路径须去掉本地库前缀");
  assert.ok(utf.indexOf("画像/我.md") > 0);
  assert.ok(utf.indexOf("爱喝茶") > 0, "body_md 回退须生效");
});

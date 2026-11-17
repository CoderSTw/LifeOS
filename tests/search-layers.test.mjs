// 流水层（逐条微信聊天 + 账单逐笔）判定的回归测试。
// 守的是今天实测出来的两件事：
//   ① 判定不能按目录一刀切——/微信/ 下 268 篇里有 120 篇是"精读/分析报告/段落索引"这类提纯产物，
//      误伤等于把他最想搜的那一层关掉；
//   ② 生成的 SQL 判定式每条 LIKE 模式都要 ≤ D1 的 50 字节上限，且不含用户输入。
import assert from "node:assert/strict";
import {
  isRawStream, RAW_STREAM_SQL, rawStreamExcluded, contentSearchLadder, utf8Bytes
} from "../src/lifeos-kit.js";
import { fakeDb } from "./fake-store.mjs";
import { expandEntities, NAMED_ENTITY_TERMS } from "../src/index.js";

let n = 0;
async function ok(label, fn) { await fn(); n++; console.log("ok -", label); }

const WX = "C:/Users/13071/Desktop/本地库/工作区/01_转换中/微信/";
const WIN = "C:\\Users\\13071\\Desktop\\本地库\\工作区\\01_转换中\\微信\\";

await ok("微信逐条聊天（清洗版/分卷/逐笔）判为流水", () => {
  assert.equal(isRawStream({ path: WX + "庄/庄_清洗版_part09.md" }), true);
  assert.equal(isRawStream({ path: WIN + "团团\\团团_清洗版.md" }), true);
  assert.equal(isRawStream({ path: "C:/x/01_转换中/交易数据/逐笔/支付宝_逐笔_part01.md" }), true);
});

await ok("微信目录下的提纯产物仍是「可搜」层（最容易误伤的一条）", () => {
  assert.equal(isRawStream({ path: WX + "庄/庄_精读报告.md" }), false);
  assert.equal(isRawStream({ path: WX + "苏雯/苏雯_分析报告.md" }), false);
  assert.equal(isRawStream({ path: WX + "江大龙辉/江大龙辉_段落索引.md" }), false);
});

await ok("非微信内容不受影响", () => {
  assert.equal(isRawStream({ path: "C:/x/01_转换中/回忆录/我的回忆录clean.md" }), false);
  assert.equal(isRawStream({ path: "C:/x/02_待上传/总时间线_微信版_v1.md" }), false);
  assert.equal(isRawStream({ path: "C:/x/01_转换中/交易数据/交易数据_清洗版.md" }), false);
  assert.equal(isRawStream({}), false);
  assert.equal(isRawStream(null), false);
});

await ok("SQL 判定式：全常量模式，每条 ≤ 50 字节，无绑定", () => {
  assert.match(RAW_STREAM_SQL, /LIKE/);
  const patterns = RAW_STREAM_SQL.match(/LIKE '([^']*)'/g).map((s) => s.slice(6, -1));
  assert.ok(patterns.length >= 5, "应覆盖正/反斜杠与逐笔，实测 " + patterns.length + " 条");
  for (const p of patterns) assert.ok(utf8Bytes(p) <= 50, "模式超 50 字节：" + p);
  assert.ok(!RAW_STREAM_SQL.includes("?"), "判定式不含占位符，也就没有注入面");
  // SQLite 的 LIKE 不认转义：反斜杠必须只有**一个**，写两个反而匹配不到真实 Windows 路径。
  const BS = String.fromCharCode(92);
  assert.ok(RAW_STREAM_SQL.includes(BS + "微信" + BS), "要有一单反斜杠的微信形式");
  assert.ok(!RAW_STREAM_SQL.includes(BS + BS), "绝不能出现双反斜杠形式");
  const frags = RAW_STREAM_SQL.split(" OR ").map((x) => x.trim());
  assert.equal(frags.length, new Set(frags).size, "分片不能重复（无斜杠标记会两种形式撞在一起）");
});

await ok("默认排除流水层；env 开关与显式参数都能改变（一个变量退回旧行为）", () => {
  assert.equal(rawStreamExcluded({}), true);
  assert.equal(rawStreamExcluded({ RAW_STREAM_SEARCHABLE: "1" }), false);
  assert.equal(rawStreamExcluded({}, { includeRaw: true }), false);
  assert.equal(rawStreamExcluded({ RAW_STREAM_SEARCHABLE: "1" }, { includeRaw: false }), true);
});

await ok("阶梯：提纯层不够 2 条时才带流水补扫一次，且提纯层结果排在前", async () => {
  const seenSql = [];
  const env = {
    DB: fakeDb([{
      sql: /SELECT/,
      all(sql) {
        seenSql.push(sql);
        const curatedOnly = /AND NOT/.test(sql);
        return curatedOnly
          ? [{ doc_id: "a", title: "庄_分析报告.md", path: WX + "庄/庄_分析报告.md", score: 9 }]
          : [{ doc_id: "a", title: "庄_分析报告.md", path: WX + "庄/庄_分析报告.md", score: 9 },
             { doc_id: "b", title: "团团_清洗版.md", path: WX + "团团/团团_清洗版.md", score: 5 },
             { doc_id: "c", title: "支付宝_逐笔_part01.md", path: "C:/x/交易数据/逐笔/支付宝_逐笔_part01.md", score: 4 }];
      }
    }]),
    KV: null
  };
  const r = await contentSearchLadder(env, "庄谨瑜", { minRows: 2, withWhere: false });
  assert.equal(seenSql.length, 2, "应当只查了两次：先提纯层，再带流水");
  assert.match(seenSql[0], /AND NOT/, "第一次必须只看提纯层");
  assert.ok(!/AND NOT/.test(seenSql[1]), "第二次才把流水带上");
  assert.equal(r.tier, "curated+stream");
  assert.equal(r.rows[0].doc_id, "a", "提纯层的命中排在最前");
  assert.equal(r.rows.length, 3, "补扫把流水层结果接在后面");
});

await ok("阶梯：提纯层够用就不再扫流水（省一次全库 LIKE）", async () => {
  const env = {
    DB: fakeDb([{
      sql: /SELECT/,
      all() {
        return [
          { doc_id: "a", title: "庄_分析报告.md", path: WX + "庄/庄_分析报告.md", score: 9 },
          { doc_id: "d", title: "庄_精读报告.md", path: WX + "庄/庄_精读报告.md", score: 7 },
          { doc_id: "e", title: "总时间线.md", path: "C:/x/02_待上传/总时间线.md", score: 6 }
        ];
      }
    }]),
    KV: null
  };
  const r = await contentSearchLadder(env, "母亲", { minRows: 2, withWhere: false });
  assert.equal(r.tier, "curated");
  assert.equal(r.rows.length, 3);
  assert.equal(seenOf(env), 1, "够 2 条就不该补扫");
});

// fakeDb 把每次 prepare 的 SQL 记在 db.prepared 上，用它数调用次数
function seenOf(env) { return env.DB.prepared.length; }

// 同义词扩展的两个历史病灶：长问句顶满 8 个实体名额时扩展被静默关掉；
// 以及名额被泛词占掉、专名（金色港湾/农业银行/江汉大学）挤不进来。
await ok("长问句实体顶满 8 个时，同义词扩展仍然触发", () => {
  const many = ["2019", "年买房", "银行流水", "对得上", "吗", "青岛", "的", "事"];
  const ex = expandEntities(many);
  assert.ok(ex.length <= 8, "LIKE 名额上限 8 不能破，实际 " + ex.length);
  assert.ok(ex.some((x) => NAMED_ENTITY_TERMS.has(x)), "扩展结果里必须有专名，实际 " + JSON.stringify(ex));
  assert.ok(NAMED_ENTITY_TERMS.has(ex[0]), "专名要排在最前，实际第一位是 " + ex[0]);
});

await ok("泛词扩展出档案里的正式叫法（体检→AppleHealth、大学→江汉大学）", () => {
  assert.ok(expandEntities(["体检"]).includes("AppleHealth"), "体检要扩出 AppleHealth");
  assert.ok(expandEntities(["大学"]).includes("江汉大学"), "大学要扩出江汉大学");
  assert.ok(expandEntities(["2023年换过工作"]).includes("入职"), "长实体里含「工作」也要能扩");
});

console.log(`\n${n} 项通过`);

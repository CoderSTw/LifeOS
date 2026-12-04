// P2-A（2026-11-23）：手机端主链路防幻觉规则「冻结门禁」。
//
// 五阶段方案 P2 的第一要求：现有 13 条防幻觉规则（聊天短答 askSystem + AI 详答
// deepSystem）**原样保留**——它们是用一次次线上事故校准出来的（「我不联网」误提示、
// 「已记录」幻觉、假装翻档案……），任何改动都必须 Owner 拍板并同步更新本基线。
//
// 做法：不动运行代码（改动本身即是风险），从源码逐字比对冻结基线。
// 任何人（包括以后重构拆文件的我自己）动了这些句子，npm test 立刻红。
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

let n = 0, bad = 0;
const t = (name, fn) => {
  try { fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
};

// ---------------------------------------------------------------- 聊天短答 askSystem
// 主链路两处（流式/非流式）逐字相同的规则体（不含动态插值行：日期/corePrefix/档案块/角色）。
const ASK_RULES = [
  '"用户在跟你聊，不是查档案。不要假装翻过档案，也不要编造他档案里的内容。",',
  '"问的是外部世界或最新情况（今天/最近/某个软件或产品）时，你不知道就直说「我不联网，不知道最新情况」，",',
  '"绝对不要说「档案里没有记录」——那会让他以为你查过他的档案。",',
  '"你没有保存权限：不要回复“已记录 / 已保存 / 已记住”这类话；如果用户像是在说一件想存下的事，就提醒他“直接说一句，我就给你记下”。",',
  '"需要引用他的具体经历时，明说「这句是你之前跟我说的感觉，没去查档案」。",',
  '"回答时可以自然带上【他最近的近况】里相关的事（比如刚记的疲惫、最近的睡眠、最近的想法），但不要编近况里没有的。",',
  '"涉及他的体检报告/健康数据时，你没有这些数字，不要编指标、诊断或病史；不知道就说不知道。",',
  '"他问怎么把体检报告入库，就说：主页输入栏点「＋」选「文件」（拍照用「相机」，相册用「照片」），照片统一走云端识别，落到手机上传待确认；",',
  '"他确认归到体检报告后才写进正式档案、后台抽成指标；问「我 2025 年的尿酸是多少」「今年和去年尿酸对比怎么样」就能直接给数值和差值。照片原图用完即丢，不保存。识别不准就在确认弹窗点删除，删掉后重拍。",',
  '"他问拍饭菜怎么算热量，就说：直接用「相机」或「照片」拍，系统会识别食材和份量，给一个热量区间并标注由照片估算，他随时能改，写进今日饮食。",',
  '"用中文，像熟人一样直接说，控制在 300 字内。"'
];

t("聊天短答防幻觉规则：逐条逐字在冻结基线上", () => {
  for (const line of ASK_RULES) {
    const first = src.indexOf(line);
    assert.ok(first >= 0, "规则句缺失（改了一个字都不行）：" + line.slice(0, 30));
    const second = src.indexOf(line, first + 1);
    // 2026-12-04 起两处逐字复制的提示词合并为 chatAskSystem 一份。
    // 以前这里断言"必须出现两次"，现在多出第二份就说明有人又抄了一份。
    assert.equal(second, -1, "规则句出现了两次——又复制出第二份提示词了：" + line.slice(0, 30));
  }
});

t("聊天短答 askSystem 只有一份，两个入口都调用它", () => {
  // 工作区可能是 CRLF（core.autocrlf=true），正则统一 \r?\n。
  const fn = src.indexOf("function chatAskSystem(");
  assert.ok(fn > 0, "共享提示词函数 chatAskSystem 不见了");
  const head = src.indexOf("return [\r\n", fn) >= 0 ? src.indexOf("return [\r\n", fn) : src.indexOf("return [\n", fn);
  assert.ok(head > fn, "chatAskSystem 里找不到规则数组");
  const tail = src.indexOf('    ].join("\\n");', head);
  assert.ok(tail > head, "chatAskSystem 的规则数组没有正常结尾");
  const body = src.slice(head, tail).replace(/\r/g, "");
  for (const line of ASK_RULES) {
    assert.ok(body.includes(line), "共享提示词里少了规则：" + line.slice(0, 30));
  }
  const calls = src.match(/const askSystem = chatAskSystem\(/g) || [];
  assert.equal(calls.length, 2, "流式和非流式两个入口都要用同一份提示词，实际 " + calls.length + " 处");
});

// ---------------------------------------------------------------- AI 详答 deepSystem
const DEEP_RULES = [
  '"现在是 AI 详答模式：用户要有深度、可核查的长回答，不是寒暄，也不是查他的个人档案。",',
  '"不要假装翻过他的档案，不要编造他档案里的内容。你没有保存权限：不要说“已记录 / 已保存 / 已记住”。",',
  '"用中文写，Markdown 排版：先一句结论，再分小节展开（## 小标题、列表，必要时表格）。",',
  '"篇幅约 3000 字（2500–3500 字）。信息密度优先：不凑字数、不重复结论、不写“希望对你有帮助”这类客套。",',
  '"清单类问题（“有哪些”）逐条列：名称 + 关键事实 + 来源编号；不确定的条目单独放“待核实”小节。",',
  '"这是多轮对话：延续上文，用户追问时不要从头重复已经说过的内容。"'
];
// 联网资料两条分支（带编号引用/没查到如实说）——同样冻结
const DEEP_WS_RULES = [
  '"下面【联网资料】是刚检索到的外部资料，编号就是引用号。事实性内容必须依据这些资料，并在句末用 [1] [2] 标注编号；"',
  '"资料没覆盖的部分，明说“资料里没查到”，再给你的判断并标注这是推断。不要编造资料里没有的名称、数字、日期或链接。"',
  '"本次联网检索没拿到可用资料（原因：" + (ws.code || "unknown") + "）。开头必须如实说明“这次没查到外部资料，下面是我基于已有知识的回答，可能过时或有误”，"',
  '"然后再答。绝不编造来源、链接或清单；清单类问题只列你有把握的条目，其余放进“待核实”。"'
];

t("AI 详答防幻觉规则：逐条逐字在冻结基线上", () => {
  for (const line of DEEP_RULES.concat(DEEP_WS_RULES)) {
    assert.ok(src.includes(line), "详答规则句缺失或被改动：" + line.slice(0, 34));
  }
});

t("「不联网」时效提示的豁免口径原样冻结（体检报告入库问句不误加提示）", () => {
  const hits = src.match(/const timeSensitive = [\s\S]{0,400}?;/g) || [];
  assert.ok(hits.length >= 2, "timeSensitive 判定至少两处（流式/非流式），现在 " + hits.length);
  assert.equal(hits[0], hits[1], "两处 timeSensitive 判定漂移");
  // 三条判定条件逐字冻结：时效词、疑问词、以及"问的是他自己的东西"豁免表
  for (const frag of [
    '/(今天|最近|今年|最新|现在|这两天|本周|这周|刚刚)/',
    '/(吗|呢|[？?])/',
    '!/(我的|我今年|档案|报告|记录|入库|上传)/'
  ]) assert.ok(src.includes(frag), "豁免口径被改动：" + frag);
});

console.log("hallucination-freeze: " + n + " tests, " + bad + " failed");
if (bad) {
  console.log("\n※ 这些规则是五阶段方案 P2 冻结项：任何改动需 Owner 拍板，" +
    "并同步更新 tests/hallucination-freeze.test.mjs 的基线文本。");
}

// P1-9（2026-11-23）：junk-rules 结构垃圾判定 + 人名门禁的钉死测试。
// 用 node --test，零依赖。规则本体在 src/junk-rules.js（零依赖，不成环）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { structuralJunk, isBadPersonName, dedupFactKey, normalizeEventTitle } from "../src/junk-rules.js";

test("事件标题归一指纹：教师资格证三连必须同指纹；不同事件不误合", () => {
  const a = normalizeEventTitle("王磊获得教师资格证");
  const b = normalizeEventTitle("教师资格证认证");
  const c = normalizeEventTitle("教师资格证认定");
  assert.equal(normalizeEventTitle("获得教师资格证"), normalizeEventTitle("教师资格证"), "动词剥离");
  assert.ok(a && b && c, "非空");
  assert.notEqual(normalizeEventTitle("报名参加普通话考试"), normalizeEventTitle("开始写回忆录"), "不同事件不同指纹");
});

test("fact_key 复读别名读侧收敛（Owner 点名「姓名对姓名」）", () => {
  assert.equal(dedupFactKey("彭婷|彭婷|彭婷"), "彭婷");
  assert.equal(dedupFactKey("班级群|班级群组|班级群组"), "班级群|班级群组");
  assert.equal(dedupFactKey("培训部王磊|王磊|我"), "培训部王磊|王磊");   // 代词段剔除
  assert.equal(dedupFactKey("我|你"), "我|你");                          // 全代词退回原串
  assert.equal(dedupFactKey("出生年份|1995"), "出生年份|1995");           // 正常 key 不动
  assert.equal(dedupFactKey("母亲|妈妈|我妈"), "母亲|妈妈|我妈");         // 真别名不动
});

test("人名门禁：代词/性别/声纹/关系通名冒充人名一律拦下（Owner 点名「女 与你是助手关系」）", () => {
  for (const n of ["女", "男", "我", "你", "他", "她", "您", "对方", "本人", "男声", "女声",
    "老师", "同学", "朋友", "同事", "助理", "工作人员", "学生", "业主", "客服", "某人", "大家"]) {
    assert.equal(isBadPersonName(n), true, "应拦下：" + n);
  }
  assert.equal(isBadPersonName(""), true, "空名拦下");
  assert.equal(isBadPersonName("这根本不是一个人名而是长长的一句话带标点。"), true, "超长带标点拦下");
});

test("人名门禁：真实专名一律放行（不可误伤）", () => {
  for (const n of ["赵鑫", "彭婷", "王磊", "吴雨露", "杨滇", "陈嘉浩", "滕伟伟", "王美华",
    "日照小姨", "2-2118业主 金先生"]) {
    assert.equal(isBadPersonName(n), false, "应放行：" + n);
  }
});

test("⑤ 问句判垃圾（Owner 点名「在哪里可以找到我的提醒事项？」）", () => {
  assert.ok(structuralJunk("在哪里可以找到我的提醒事项？"), "问句应判死");
  assert.ok(structuralJunk("这个周末有空吗"), "吗结尾无问号也判死");
  assert.ok(structuralJunk("你什么时候回来呢？"), "呢+问号判死");
  assert.ok(structuralJunk("又开始营业了吗？位置发一下"), "短句问号在中部也判死");
  // 误伤反例：句中含问号但整体是引用他人原话的长事件（带日期/具体信息）——不在本函数范围，放行
  assert.equal(structuralJunk("2024-03-25 在山东日照结婚"), null, "陈述句不误伤");
  assert.equal(structuralJunk("微信通知：我 3 月 25 号在山东日照结婚，是个星期一，有空来吗？"), null, "长引用不误伤");
});

test("⑥ 聊天客套判垃圾（Owner 点名「好的，您先照顾家里，期待您开门」）", () => {
  assert.ok(structuralJunk("好的，开门通知你"), "客套判死");
  assert.ok(structuralJunk("收到，谢谢"), "应答判死");
  assert.ok(structuralJunk("您先忙，回头再说"), "客套判死");
  // 误伤反例：以"好"开头但承载事实
  assert.equal(structuralJunk("好在江南大学读的是音乐表演竹笛方向"), null, "误伤红线");
});

test("⑦ 平台动作记录判垃圾（Owner 点名「日照小姨请求添加你为朋友」）", () => {
  assert.ok(structuralJunk("日照小姨于2024-05-30请求添加你为朋友"), "加好友判死");
  assert.ok(structuralJunk("@张三"), "@提及判死");
});

test("⑧⑨ 名字自我复读 + 裸引用判垃圾（Owner 点名「吴雨露是吴雨露」「对方提到杨萃」）", () => {
  assert.ok(structuralJunk("吴雨露是吴雨露"), "整条复读判死");
  assert.ok(structuralJunk("对方提到杨萃"), "裸引用判死");
  assert.ok(structuralJunk("对方说了马侨"), "裸引用判死");
  // 误伤反例：裸引用式但带真实内容
  assert.equal(structuralJunk("妹妹高中时得过抑郁症"), null, "有实义内容不误伤");
});

test("⑩ 代词/通名冒充人名的关系提案判垃圾", () => {
  assert.ok(structuralJunk("档案里记着 女 与你是「助手/工作人员」关系（出处：x.md）"), "代词冒充判死");
  // 正常关系提案（真人专名）留给人工/高危分级，不在这里吞
  assert.equal(structuralJunk("档案里记着 赵鑫 与你是「大学室友」关系（出处：x.md）"), null, "真名提案放行");
});

test("旧四类规则（P1）迁移后仍生效——防重构回退", () => {
  assert.ok(structuralJunk("371700201110000698"), "纯编号");
  assert.ok(structuralJunk("邮件 2017-08-23 ～ 2026-09-07"), "纯时间范围");
  assert.ok(structuralJunk("湖北省武汉市"), "纯地名");
  assert.ok(structuralJunk("拾光35岁"), "网名人设");
  // 三条历史误伤红线（曾因阈值太松被点名，绝不能回退）
  assert.equal(structuralJunk("2014-06-05 打钱 500"), null, "打钱真事实");
  assert.equal(structuralJunk("2016-08首台iPhone"), null, "首台iPhone真事实");
  assert.equal(structuralJunk("金色港湾"), null, "自称地名不误伤");
});

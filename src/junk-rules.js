// LifeOS P1-9（2026-11-23）：生成端垃圾判定的唯一共享模块。
//
// 零依赖纯函数——daily-batch / modelscope-daily / lifeos-kit / confirmations
// 都可以 import 它，不会成环（这是把 junkVerdict 从 daily-batch 抽出来的全部原因：
// 夜间叙事管线 modelscope-daily 想要同一套规则，但直接 import daily-batch 会绕环）。
//
// 背景（P1-8 抽样被 Owner 打回）：中价值清单里混着「2016·夜间叙事·疫情」
// 「在哪里可以找到我的提醒事项？」「好的，您先照顾家里」「日照小姨请求添加你为朋友」
// 「档案里记着 女 与你是助手关系」「吴雨露是吴雨露」——这些全是候选生成端的结构
// 缺陷，靠人工逐条点是点不完的，必须在生成入口拦死。
//
// 判定原则与 P1 一致：宁可漏判交给模型/人工，不可误伤真事实。
// 每条新规则都附了误伤反例（写进 tests/junk-rules.test.mjs 钉死）。

// —— 人名槽黑名单：代词、性别、声纹标签、关系通名。
// 抽到这些词当"人名"的一律是模型没分清叙述角色——既不进人物表，
// 也不投「X 与你是 Y 关系」提案（抽样第 6 条「女 与你是助手/工作人员」
// 就是把表格列名「女」当成了人名）。
const NAME_GENERIC = new Set([
  "男", "女", "我", "你", "他", "她", "它", "您",
  "对方", "本人", "自己", "用户", "客户", "网友",
  "男声", "女声", "旁白", "说话人", "发言人",
  "老师", "同学", "朋友", "同事", "助理", "工作人员",
  "学生", "业主", "患者", "客服", "老板", "领导", "经理", "队长",
  "爸爸", "妈妈", "哥哥", "姐姐", "弟弟", "妹妹", "老公", "老婆",
  "某人", "别人", "大家", "我们", "你们", "他们", "她们"
]);

export function isBadPersonName(name) {
  const n = String(name == null ? "" : name).trim();
  if (!n) return true;                                   // 空名本来就不该进表
  if (NAME_GENERIC.has(n)) return true;                  // 代词/通名冒充人名
  if (/^(男|女|我|你|他|她|您)声?$/.test(n)) return true; // 声纹/人称变体
  if (n.length > 12) return true;                        // 超 12 字的不是人名，是句子
  if (/[？?。！!，,；;：:]/.test(n)) return true;         // 带标点的不是人名
  return false;
}

// —— P1-9 fact_key 展示去重：「彭婷|彭婷|彭婷」「班级群|班级群组|班级群组」这类
// 模型复读别名，历史数据不改库（key 还兼作版本账本关联键），只在读侧展示时收敛。
// 规则：按 | 分段去重；纯代词段（我/你/他…）在还剩 ≥1 段时剔除；全空退回原串。
export function dedupFactKey(key) {
  const raw = String(key == null ? "" : key);
  const segs = [];
  for (const seg of raw.split("|")) {
    const s = seg.trim();
    if (s && !segs.includes(s)) segs.push(s);
  }
  if (!segs.length) return raw;
  // 夜间关系提案老格式「束磊|关系|你和束磊」：第三段只是第一段的复读，剥掉。
  if (segs.length >= 3 && segs[2] === "你和" + segs[0]) segs.splice(2, 1);
  const useful = segs.filter((s) => !/^(我|你|他|她|它|对方|本人|男|女|这事|这个|那个)$/.test(s));
  return (useful.length ? useful : segs).join("|");
}

// —— P1-9 事件标题归一指纹：夜间叙事按主题各自抽取，同一件事换个动词就重复入库
// （抽样实测「获得教师资格证 / 教师资格证认证 / 教师资格证认定」三连）。
// 剥掉常见抽取动词和标点后的核心串，用作写前查重的比较键。
export function normalizeEventTitle(t) {
  return String(t == null ? "" : t)
    .replace(/[\s，,。.、！!？?：:；;·\-—~（）()【】\[\]"'“”]/g, "")
    .replace(/^(?:获得|参加|开始|报名|考取|通过|完成|拿到|进行|举办)/, "")
    .replace(/(?:认证|认定|考试|考证)$/, "");
}


// —— 候选值的结构性垃圾判定（返回 null = 判不死，交给预检模型/人工）。
// 参数与返回形状和 daily-batch.junkVerdict 完全一致，迁移无痛。
export function structuralJunk(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const bare = raw.replace(/[\s\-_/.,:;、，。：（）()\[\]【】~～—–至到第页]/g, "");
  const digits = (bare.match(/\d/g) || []).length;
  const cjk = (bare.match(/[\u4e00-\u9fa5]/g) || []).length;
  // ① 纯编号／账号／证件号：整条一个汉字都没有。
  //    阈值踩过坑：早先允许"最多 2 个汉字"，误伤过「2014-06-05 打钱 500」——保持原口径。
  if (digits >= 6 && cjk === 0) return { verdict: "drop", score: 5, why: "纯编号，不是事实" };
  // ② 纯时间范围："某日期 ～ 某日期"，是容器元数据不是人生事件。
  const D = "(?:(?:19|20)\\d{2}(?:\\s*[-/.年]\\s*\\d{1,2})?(?:\\s*[-/.月]\\s*\\d{1,2})?\\s*[日号]?)";
  const RANGE = new RegExp(
    "^(?:(?:邮件|照片|截图|记录|聊天|文件夹)?\\s*)?" + D +
    "\\s*[~～\\-—–至到]+\\s*(?:" + D + "|至今|现在?)" +
    "\\s*(?:共\\s*\\d+\\s*[封条张次页]?|更新|活跃|发布|归档)?\\s*$"
  );
  if (RANGE.test(raw)) return { verdict: "drop", score: 5, why: "纯时间范围，不是事实" };
  // ③ 纯行政区划：短到装不下谓语的地名（刻意不含湾/港/园，金色港湾不能误伤）。
  if (raw.length <= 10 && /^(全国|全省)?[\u4e00-\u9fa5]{1,6}(省|市|区|县|镇|乡|村)$/.test(raw)) {
    return { verdict: "drop", score: 10, why: "纯地名，不是事实" };
  }
  // ④ 网名人设：「拾光35岁」「Lea真实94年」。
  if (/^[\u4e00-\u9fa5A-Za-z0-9_]{1,8}(真实)?(19|20)?\d{2}\s*年(份?)?$/.test(raw)
    || /^[\u4e00-\u9fa5A-Za-z0-9_]{1,8}\d{1,3}\s*岁$/.test(raw)) {
    return { verdict: "drop", score: 10, why: "网名/人设，不是他的事实" };
  }
  // ⑤ P1-9 问句：聊天里的提问不是关于他的事实。
  //    口径按长度分：≤20 字的短句带问号（无论在句尾还是句中）判死——
  //    「在哪里可以找到我的提醒事项？」「又开始营业了吗？位置发一下」都在此列；
  //    长句带问号的多是引用他人原话（34 字婚讯「…有空来吗？」是真事件），不碰，交给预检。
  if (raw.length <= 20 && /[？?]/.test(raw)) {
    return { verdict: "drop", score: 5, why: "一句提问，不是事实" };
  }
  if (raw.length <= 20 && /(吗|呢)[。！!~～\s]*$/.test(raw)) {
    return { verdict: "drop", score: 8, why: "短疑问收尾，不是事实" };
  }
  // ⑥ P1-9 聊天客套/即时应答：句首寒暄且短到没有承载事实的余地
  //    （「好的，您先照顾家里，期待您开门」「收到，谢谢」）。
  //    限长 ≤25 字防误伤「好的方面是…」这类开头巧合；真正的事实句一般更长且有专名。
  if (raw.length <= 25
    && /^(好的|收到|谢谢|多谢|麻烦您?|您好|你好|期待您?|您先忙|您先|行吧|可以呀?|没事|不用了|不好意思|辛苦了)[，。！!、,～~\s]/.test(raw)) {
    return { verdict: "drop", score: 5, why: "聊天客套，不是事实" };
  }
  // ⑦ P1-9 系统/动作元数据：加好友请求、@某人这类平台动作记录。
  if (/请求添加.{0,10}(朋友|好友|微信)/.test(raw) || /^@[\u4e00-\u9fa5A-Za-z0-9_]{1,20}$/.test(raw)) {
    return { verdict: "drop", score: 10, why: "平台动作记录，不是事实" };
  }
  // ⑧ P1-9 自我复读（整条就是「X是X」）：抽取器把名字抄了两遍，没有任何增量信息。
  //    只判整条精确形态；「吴雨露是吴雨露,前女友,…」这种后半句有实义的留给模型/人工。
  if (/^([\u4e00-\u9fa5A-Za-z0-9]{2,6})[,，]?是?\1[。！!]?$/.test(raw)) {
    return { verdict: "drop", score: 5, why: "名字自我复读，无信息" };
  }
  // ⑨ P1-9「对方提到X」裸引用：只记了"提到过"这个动作，没有关于他的任何事实
  //    （「对方提到杨萃」）。带具体内容的（「对方提到妹妹得过抑郁症」）不在列——
  //    那条含"抑郁症"会走高危人工档，不该在这里被吞。
  if (/^对方(提到|说了|问)(了)?[\u4e00-\u9fa5A-Za-z0-9]{1,8}[。！!]?$/.test(raw)) {
    return { verdict: "drop", score: 10, why: "裸引用，无事实内容" };
  }
  // ⑩ P1-9 档案出处复读：夜间关系提案的整句模板 + 表格列名垃圾（「档案里记着 女 与你是…」）。
  //    名字位置命中通名黑名单的直接判死；正常关系提案（「档案里记着 赵鑫 与你是…同学」）
  //    不判——那条该由 relation 的真实性和高危分级去管。
  const relM = raw.match(/^档案里记着\s*(\S{1,8})\s*与你是/);
  if (relM && isBadPersonName(relM[1])) {
    return { verdict: "drop", score: 5, why: "称谓/代词被当成人名" };
  }
  return null;
}

// 模块地图（2026-11-21）：UI 板块的单一事实来源。
// 为什么需要：设置里曾有「健康日报」、今天页有「健康」、又临时加过「值得调整」，
// 三个入口消费同一类数据，用户看到的是"重复、分散、不知道看哪个"，而代码里没有任何检查会发现这件事。
// 规矩：一个 topic 只能有一个 primary 主入口；要加第二个板块，必须先拆迁主入口或换 topic。
// scripts/check-module-duplicates.mjs 会在每次 npm test 时校验这张表。

export const MODULE_MAP = [
  // 今天页
  { id: "thealthSec", label: "健康", place: "today", topic: "health", primary: true,
    sources: ["today/summary", "personal-health", "health/latest", "health/analyze"],
    note: "数字 + 结论 + 一件值得调整的事；日报详情在同一张卡的折叠区，不再单设板块" },
  { id: "tsynSec", label: "综合", place: "today", topic: "synthesis", primary: true, sources: ["life/synthesis"] },
  { id: "trecSec", label: "记录", place: "today", topic: "records", primary: true, sources: ["today/summary"] },
  { id: "texerciseSec", label: "运动", place: "today", topic: "exercise", primary: true, sources: ["today/summary"] },
  { id: "ttodoSec", label: "待办", place: "today", topic: "todos", primary: true, sources: ["today/summary"] },
  { id: "tcardSec", label: "确认", place: "today", topic: "confirm", primary: true, sources: ["today/summary", "cards"] },
  { id: "tgapSec", label: "缺口", place: "today", topic: "gaps", primary: true, sources: ["gaps"] },
  { id: "teventSec", label: "事件", place: "today", topic: "events", primary: true, sources: ["events"] },
  { id: "tideasSec", label: "妙想", place: "today", topic: "ideas", primary: true, sources: ["today/summary"] },
  { id: "tdigestSec", label: "简报", place: "today", topic: "digest", primary: true, sources: ["digest/today"] },
  { id: "tsysSec", label: "系统健康", place: "today", topic: "system-health", primary: true,
    sources: ["system-health"], note: "诊断系统状态，与个人健康 health 是两个不同主题" },
  // 设置抽屉
  { id: "guideFold", label: "使用说明", place: "settings", topic: "manual", primary: true, sources: ["manual"] },
  { id: "quotaFold", label: "模型额度", place: "settings", topic: "quota", primary: true, sources: ["quota", "cost"] },
  { id: "archiveFold", label: "档案库", place: "settings", topic: "archive", primary: true, sources: ["stats", "tree"] },
  { id: "uploadFold", label: "数据增补", place: "settings", topic: "ingest", primary: true, sources: [] },
  { id: "bigFold", label: "后台任务", place: "settings", topic: "jobs", primary: true, sources: ["daily/status"] },
  { id: "factFold", label: "一页小抄", place: "settings", topic: "facts", primary: true, sources: ["facts"] },
  { id: "insightFold", label: "模型洞察", place: "settings", topic: "insights", primary: true, sources: ["life/synthesis"] },
  { id: "timelineFold", label: "时间线", place: "settings", topic: "timeline", primary: true, sources: ["timeline"] },
  { id: "recallFold", label: "回忆录查漏", place: "settings", topic: "recall", primary: true, sources: ["recall/matrix", "gaps"], note: "8 阶段×8 维度的覆盖热力图，与今天的缺口卡(tgapSec)不同：这里看长期历程空白" },
  { id: "lifeCurveFold", label: "历程曲线", place: "settings", topic: "life-curve", primary: true, sources: ["timeline/money", "timeline/relation"], note: "账单/微信按年月聚合的钱与关系曲线，与 timelineFold(事件列表)、recallFold(覆盖矩阵) 是三个不同主题；点柱子下钻 timeline/month 在同一板块内展开，不另立入口" },
  { id: "crossLinkFold", label: "多维联动", place: "settings", topic: "cross-link", primary: true, sources: ["relations", "relations/build", "cross/health-life"], note: "人物×事件×微信×账单 ±7 天邻近匹配候选 + 健康×生活对照；与 lifeCurveFold(曲线) / recallFold(查漏矩阵) 主题不同——这里看跨源关联" },
  { id: "memoModal", label: "回忆录原版", place: "sheet", topic: "oral-memoir", primary: true, sources: ["memoir/say", "memoir/original"], note: "「回忆模式」逐字累积的口述原版（一份 documents 文档，path=本地库/回忆录/lifeos 口述回忆录.md）；入口在输入框上方浅黄「回忆」开关的＋菜单里。与 recallFold(查漏矩阵，看缺什么) 不同：这里看已经说过的原话，是一切衍生物的源文件" },
  { id: "exportFold", label: "带走我的数据", place: "settings", topic: "export", primary: true, sources: [] },
  { id: "moduleFold", label: "模块开关", place: "settings", topic: "module-switch", primary: true, sources: [] },
  { id: "uiFold", label: "界面编排", place: "settings", topic: "ui-layout", primary: true, sources: [] },
  { id: "keyFold", label: "访问密钥", place: "settings", topic: "access-key", primary: true, sources: [] }
];

// 历史上出现过、已合并掉的重复入口。出现即报错——别再复活它们。
export const RETIRED_MODULES = [
  { id: "healthFold", label: "健康日报（设置）", mergedInto: "thealthSec", why: "与今天页健康板块重复，2026-11-21 合并" },
  { id: "tphSec", label: "值得调整（独立卡）", mergedInto: "thealthSec", why: "健康建议应和健康数字在同一张卡，不另起板块" }
];

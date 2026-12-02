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
  { id: "trecSec", label: "记录", place: "today", topic: "records", primary: true, sources: ["today/summary", "note/save"], note: "对话里记的一句写进统一随手记 本地库/随手记/随手记.md；拍照归到随手记的内容也进同一份，不单设入口" },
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
  { id: "guideEntry", label: "使用说明", place: "settings", topic: "manual", primary: true, sources: ["manual"],
    note: "进入型条目（右侧 ›），点了开独立窗口，不是折叠块；云端优先，读不到用页面兜底" },
  { id: "logEntry", label: "升级记录", place: "settings", topic: "changelog", primary: true, sources: ["changelog"],
    note: "进入型条目；原来只藏在「使用说明」弹窗标题栏里，U-032 独立成设置第一屏的一行，未读红点走 meta 最新日期、不联网" },
  { id: "quotaEntry", label: "每日额度", place: "settings", topic: "quota", primary: true, sources: ["quota", "cost"] },
  { id: "archiveFold", label: "档案库", place: "settings", topic: "archive", primary: true, sources: ["tree"] },
  { id: "fileInput", label: "文件", place: "composer", topic: "ingest", primary: true, sources: ["intake/create"], note: "＋菜单三项之一：只收 md/txt/csv/json/log，输入样式可选但最终统一转 md；规则先判分类，判不出立即调免费模型；先落手机上传/待确认，手动确认细分后才进对应 md。原设置板块 uploadFold 已退役" },
  { id: "cameraInput", label: "相机", place: "composer", topic: "camera", primary: true, sources: ["intake/analyze", "intake/create"], note: "＋菜单三项之一：capture=environment，一次一张；照片统一走云端视觉识别文字或饭菜热量，原图只在浏览器内存里暂存到确认归档后清除，不写 D1/KV/R2" },
  { id: "photoInput", label: "照片", place: "composer", topic: "photo", primary: true, sources: ["intake/analyze", "intake/create"], note: "＋菜单三项之一：相册多选，每张直接云端识别；原图不落盘、不入库，只留到确认后清除；识别结果先在确认弹窗核对" },
  { id: "intakeBanner", label: "手机上传横幅", place: "global", topic: "intake-progress", primary: true, sources: ["intake/status"], note: "最高层级顶部横幅，手机/电脑共用；处理中/待确认/失败聚合展示，确认后消失，不阻塞其它操作" },
  { id: "intakeModal", label: "细分归类确认", place: "modal", topic: "intake-confirm", primary: true, sources: ["intake/status", "intake/preview", "intake/reanalyze", "intake/discard", "intake/confirm"], note: "一次批次一次确认：先回读识别正文核对，问「内容准确吗」，点「我要改」就地修正；识别不准或失败项点「删除」即摘掉待确认 md 块，可重拍；确认对象是类型/关键推断，不是逐条事实；随手记归档进同一份 本地库/随手记/随手记.md" },
  { id: "factFold", label: "一页小抄", place: "settings", topic: "facts", primary: true, sources: ["facts"] },
  { id: "recallEntry", label: "回忆录查漏", place: "settings", topic: "recall", primary: true, sources: ["recall/matrix", "gaps"], note: "2026-12-02 从抽屉折叠块改为独立弹窗：问题在前能直接答，覆盖矩阵在后看全貌；空白=白底灰细框" },
  { id: "lifeCurveFold", label: "历程曲线", place: "settings", topic: "life-curve", primary: true, sources: ["timeline/money", "timeline/relation"], note: "账单/微信按年月聚合的钱与关系曲线，与 recallEntry(查漏弹窗) 是不同主题；点柱子下钻 timeline/month 在同一板块内展开，不另立入口" },
  { id: "crossLinkFold", label: "多维联动", place: "settings", topic: "cross-link", primary: true, sources: ["relations", "relations/build", "cross/health-life"], note: "人物×事件×微信×账单 ±7 天邻近匹配候选 + 健康×生活对照；与 lifeCurveFold(曲线) / recallEntry(查漏弹窗) 主题不同——这里看跨源关联" },
  { id: "memoModal", label: "回忆录原版", place: "archive", topic: "oral-memoir", primary: true, sources: ["memoir/say", "memoir/original"], note: "「回忆模式」逐字累积的口述原版，按册存（path=本地库/回忆录/lifeos 口述回忆录.md、-2.md、-3.md…，单册写满自动开下一册，查看时分册切换）。2026-11-27 从＋菜单退役，回看走档案库「回忆录正文」，弹窗只留导出能力；写回忆用输入框的「回忆」开关。与 recallEntry(查漏弹窗，看缺什么) 不同：这里看已经说过的原话，是一切衍生物的源文件" },
  { id: "exportFold", label: "导出数据", place: "settings", topic: "export", primary: true, sources: [] },
  { id: "keyFold", label: "访问密钥", place: "settings", topic: "access-key", primary: true, sources: [] }
];

// 历史上出现过、已合并掉的重复入口。出现即报错——别再复活它们。
export const RETIRED_MODULES = [
  { id: "healthFold", label: "健康日报（设置）", mergedInto: "thealthSec", why: "与今天页健康板块重复，2026-11-21 合并" },
  { id: "tphSec", label: "值得调整（独立卡）", mergedInto: "thealthSec", why: "健康建议应和健康数字在同一张卡，不另起板块" }
];

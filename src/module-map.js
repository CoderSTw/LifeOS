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
  { id: "tfourSec", label: "一眼", place: "today", topic: "today-overview", primary: true,
    sources: ["home/four", "life/synthesis", "/m/api/glance"],
    note: "U-052 信息中心：页面叫「今天」，这张卡叫「一眼」（不重名）。层次：今日天气 → 「额度」（整行可点开每日额度弹窗；先今天所有模型调用总数，再昨晚产出；不报百分比——各家额度单位不通约，报了是假账）→ 要我确认/值得关注两句 → 昨晚的整理。四句砍到两句：我最近怎么样（天气+健康卡已覆盖）、它了解到什么（工程指标）已删" },
  { id: "tsynSec", label: "综合", place: "today", topic: "synthesis", primary: false, sources: ["life/synthesis"],
    note: "U-048 并入 tfourSec（今天）作「昨晚的整理」子块，保留 id 供 home/four 第④问锚点；超过 2 天的不再显示（SYNTHESIS_FRESH_DAYS）" },
  { id: "trecSec", label: "记录", place: "today", topic: "records", primary: true, sources: ["today/summary", "note/save"], note: "对话里记的一句写进统一随手记 本地库/随手记/随手记.md；拍照归到随手记的内容也进同一份，不单设入口。U-046 妙想并入本卡底部作次级小注" },
  { id: "texerciseSec", label: "运动", place: "today", topic: "exercise", primary: false, sources: ["today/summary"],
    note: "U-046 并入 thealthSec（健康）作一行小注（昨天的量），保留 id 供脚本定位，不再独立卡片" },
  { id: "tpendingSec", label: "等你处理", place: "today", topic: "pending", primary: true,
    sources: ["today/summary", "gaps", "events", "decisions/due", "interview/next"],
    note: "U-045 六块待处理合成一张卡：内部按「要拍板 / 要回答 / 要做」分组，保留原 id 作 home/four 锚点" },
  { id: "ttodoSec", label: "待办", place: "today", topic: "todos", primary: false, sources: ["today/summary"], note: "U-045 作为 tpendingSec「要做」分组，保留 id 供锚点，不再独立卡片" },
  { id: "tcardSec", label: "确认", place: "today", topic: "confirm", primary: false, sources: ["today/summary", "cards"], note: "U-045 作为 tpendingSec「要拍板」分组，保留 id 供锚点，不再独立卡片" },
  { id: "tgapSec", label: "缺口", place: "today", topic: "gaps", primary: false, sources: ["gaps"], note: "U-045 作为 tpendingSec「要回答」分组，保留 id 供锚点，不再独立卡片" },
  { id: "teventSec", label: "事件", place: "today", topic: "events", primary: false, sources: ["events"], note: "U-045 作为 tpendingSec「要拍板」分组，保留 id 供锚点，不再独立卡片" },
  { id: "tideasSec", label: "妙想", place: "today", topic: "ideas", primary: false, sources: ["today/summary"],
    note: "U-046 并入 trecSec（记录）作底部次级小注（最近 3 条），保留 id 供脚本定位，不再独立卡片" },
  { id: "tdigestSec", label: "简报", place: "today", topic: "digest", primary: true, sources: ["digest/today"],
    note: "U-048 拆回独立卡，放在今天页最底（系统健康之前）——它内容最多，放中间会把「等你处理」推下去" },
  { id: "tsysSec", label: "系统健康", place: "today", topic: "system-health", primary: true,
    sources: ["system-health"], note: "诊断系统状态，与个人健康 health 是两个不同主题；U-046 页面底部的后台跑批状态行 tstatus 也收进本卡折叠体" },
  // 设置抽屉
  { id: "guideEntry", label: "使用说明", place: "settings", topic: "manual", primary: true, sources: ["manual"],
    note: "进入型条目（右侧 ›），点了开独立窗口，不是折叠块；云端优先，读不到用页面兜底" },
  { id: "logEntry", label: "升级记录", place: "settings", topic: "changelog", primary: true, sources: ["changelog"],
    note: "进入型条目；原来只藏在「使用说明」弹窗标题栏里，U-032 独立成设置第一屏的一行，未读红点走 meta 最新日期、不联网" },
  { id: "quotaModal", label: "每日额度弹窗", place: "today", topic: "quota", primary: true, sources: ["quota", "cost"],
    note: "U-052 / U-054 / U-056 / U-057 / U-058 / U-059 / U-062：入口从设置 quotaEntry 移到一眼卡「额度」行（整行可点弹窗）；弹窗先看今天总调用数（hero 行尾 dqMeta「数据截至15:18 · 昨天调用258」）与补缺口提醒再看页签；额度页逐模型行：单品牌logo+「品牌-模型」名+三列对齐，共享池并回成员行共显「约N次/余额」，说明行点共池标或剩余数展开（手机无hover），0调用未动用收起；明细页（今天已执行按产出排+无新活折叠、待执行、夜间产出、意图自检两通道、批量顺序口径同额度页；等你处理块已删），调试开关收进「高级」折叠区（跑一轮带预算提示、按钮防连点）" },
  { id: "archiveFold", label: "档案库", place: "settings", topic: "archive", primary: true, sources: ["tree"] },
  { id: "fileInput", label: "文件", place: "composer", topic: "ingest", primary: true, sources: ["intake/create"], note: "＋菜单三项之一：只收 md/txt/csv/json/log，输入样式可选但最终统一转 md；规则先判分类，判不出立即调免费模型；先落手机上传/待确认，手动确认细分后才进对应 md。原设置板块 uploadFold 已退役" },
  { id: "cameraInput", label: "相机", place: "composer", topic: "camera", primary: true, sources: ["intake/analyze", "intake/create"], note: "＋菜单三项之一：capture=environment，一次一张；照片统一走云端视觉识别文字或饭菜热量，原图只在浏览器内存里暂存到确认归档后清除，不写 D1/KV/R2" },
  { id: "photoInput", label: "照片", place: "composer", topic: "photo", primary: true, sources: ["intake/analyze", "intake/create"], note: "＋菜单三项之一：相册多选，每张直接云端识别；原图不落盘、不入库，只留到确认后清除；识别结果先在确认弹窗核对" },
  { id: "intakeBanner", label: "手机上传横幅", place: "global", topic: "intake-progress", primary: true, sources: ["intake/status"], note: "最高层级顶部横幅，手机/电脑共用；处理中/待确认/失败聚合展示，确认后消失，不阻塞其它操作" },
  { id: "intakeModal", label: "细分归类确认", place: "modal", topic: "intake-confirm", primary: true, sources: ["intake/status", "intake/preview", "intake/reanalyze", "intake/discard", "intake/confirm"], note: "一次批次一次确认：先回读识别正文核对，问「内容准确吗」，点「我要改」就地修正；识别不准或失败项点「删除」即摘掉待确认 md 块，可重拍；确认对象是类型/关键推断，不是逐条事实；随手记归档进同一份 本地库/随手记/随手记.md" },
  { id: "factFold", label: "一页小抄", place: "settings", topic: "facts", primary: true, sources: ["facts"] },
  { id: "recallEntry", label: "回忆录查漏", place: "today", topic: "recall", primary: true, sources: ["recall/matrix", "gaps"], note: "U-044 从设置搬进今天页 tgapSec（几件事），仍开独立弹窗：问题在前能直接答，覆盖矩阵在后看全貌；板块因常驻入口不再因无缺口而隐藏" },
  { id: "lifeCurveFold", label: "历程曲线", place: "today", topic: "life-curve", primary: true, sources: ["timeline/money", "timeline/relation"], note: "U-044 从设置搬进今天页 thealthSec（健康）二级折叠，展开才加载；点柱子下钻 timeline/month 仍在同一容器内展开，不另立入口" },
  { id: "crossLinkFold", label: "多维联动", place: "today", topic: "cross-link", primary: true, sources: ["relations", "relations/build", "cross/health-life"], note: "U-044 从设置搬进今天页 teventSec（确认事件）二级折叠，展开才加载；内容仍不铺进事件列表，与 recallEntry(查漏) / lifeCurveFold(曲线) 主题不同" },
  { id: "memoModal", label: "回忆录原版", place: "archive", topic: "oral-memoir", primary: true, sources: ["memoir/say", "memoir/original"], note: "「回忆模式」逐字累积的口述原版，按册存（path=本地库/回忆录/lifeos 口述回忆录.md、-2.md、-3.md…，单册写满自动开下一册，查看时分册切换）。2026-11-27 从＋菜单退役，回看走档案库「回忆录正文」，弹窗只留导出能力；写回忆用输入框的「回忆」开关。与 recallEntry(查漏弹窗，看缺什么) 不同：这里看已经说过的原话，是一切衍生物的源文件" },
  { id: "exportFold", label: "导出数据", place: "settings", topic: "export", primary: true, sources: [] },
  { id: "keyFold", label: "访问密钥", place: "settings", topic: "access-key", primary: true, sources: [] }
];

// 历史上出现过、已合并掉的重复入口。出现即报错——别再复活它们。
export const RETIRED_MODULES = [
  { id: "healthFold", label: "健康日报（设置）", mergedInto: "thealthSec", why: "与今天页健康板块重复，2026-11-21 合并" },
  { id: "tphSec", label: "值得调整（独立卡）", mergedInto: "thealthSec", why: "健康建议应和健康数字在同一张卡，不另起板块" }
];

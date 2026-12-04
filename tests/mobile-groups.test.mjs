// 2026-11-25 设置抽屉结构回归（原 2026-11-14 版本已重写）。
// 当前契约：账号条/隐藏死面板/空组全部删除；三组按「配置 → 数据操作 → 只读看板」组织；
// 折叠图标语义统一；密钥连接后隐藏、保留轻量管理入口；旧命名已清。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const readFileSync = fs.readFileSync;
import { MOBILE_HTML } from "../src/mobile-page.js";

function drawerHtml() {
  const a = MOBILE_HTML.indexOf('id="setDrawer"');
  const b = MOBILE_HTML.indexOf("</aside>", a);
  assert.ok(a > 0 && b > a, "模板里找不到设置抽屉");
  return MOBILE_HTML.slice(a, b);
}

test("旧的任务/模型手动入口整块不在页面里（模型不再手动选）", () => {
  assert.doesNotMatch(MOBILE_HTML, /id="modeSheet"/, "模式选择面板必须删除");
  assert.doesNotMatch(MOBILE_HTML, /id="btnMode"/, "手动模型/角色胶囊必须删除");
  assert.doesNotMatch(MOBILE_HTML, /id="taskChatModal"/, "任务对话弹窗必须删除");
  // 2026-11-25：常驻任务按钮是右轨圆钮，不是顶栏按钮。
  assert.match(MOBILE_HTML, /id="btnTasks" class="rail-btn"/, "任务按钮应是右轨圆钮，不是顶栏按钮");
  assert.doesNotMatch(MOBILE_HTML, /GLM-5\.3-FlashX/, "付费模型项必须删除");
});

function quotaModalHtml() {
  const a = MOBILE_HTML.indexOf('id="quotaModal"');
  const b = MOBILE_HTML.indexOf('id="docModal"', a);
  assert.ok(a > 0 && b > a, "模板里找不到每日额度弹窗");
  return MOBILE_HTML.slice(a, b);
}

test("「每日额度」入口已移出设置，容器都在弹窗里", () => {
  const html = drawerHtml();
  assert.doesNotMatch(html, /id="quotaEntry"|id="quotaEntryN"/, "U-052：设置里不再有每日额度入口");
  assert.doesNotMatch(html, /id="quotaFold"/, "折叠块已移除");
  assert.doesNotMatch(html, /id="quotaList"|id="costBox"/);
  const modal = quotaModalHtml();
  ["dailyJobs", "dailyDrainStages", "dqDoneN", "dqPendingN", "dailyModels", "dailyIntent", "dailyInsights", "dailyRun",
    "dailyDrainOrder", "dailyFindings", "quotaClose", "dqCappedList", "dqUncappedList"]
    .forEach((id) => assert.ok(modal.includes('id="' + id + '"'), "弹窗缺少容器 " + id));
  assert.doesNotMatch(modal, /id="dailyDuty"/, "U-054：岗位牌已删，别复活");
  assert.doesNotMatch(modal, /id="dailyDrain"/, "U-059：额度进度块与额度页重复，已删，别复活");
});

test("U-054 / U-056：页签置顶；两张清单收进明细页；额度页逐模型", () => {
  const modal = quotaModalHtml();
  assert.match(MOBILE_HTML, /\.quota-modal \.modal-card\{max-height:85vh\}/, "弹窗高度要够，不能挤在 70vh");
  assert.match(MOBILE_HTML, /#quotaModal \.krow\{/, "U-036 的排版修正必须跟着容器搬进弹窗");
  assert.doesNotMatch(MOBILE_HTML, /#quotaFold/, "旧容器作用域要清干净，否则排版修复失效");

  const tabs = modal.indexOf('class="dq-tabs"');
  const hero = modal.indexOf('class="dq-hero"');
  const tip = modal.indexOf('id="dqGlanceTipBox"');
  const limits = modal.indexOf('data-pane="limits"');
  const detail = modal.indexOf('data-pane="detail"');
  assert.ok(hero > 0 && tip > hero && tabs > tip && limits > tabs && detail > limits,
    "顺序必须是：大数字→补缺口提醒→页签→额度→明细（U-057）");

  // U-056：两张清单搬进明细页；U-062③：明细里的「等你处理」块已删（与今天页卡重复）
  const detailHtml = modal.slice(detail);
  assert.match(detailHtml, /今天已执行/);
  assert.match(detailHtml, /榨干额度待执行/);
  assert.ok(detailHtml.indexOf('id="dailyJobs"') < detailHtml.indexOf('id="dailyDrainStages"'), "先已执行再待执行");
  assert.doesNotMatch(modal, /id="dailyPending"/, "U-062③：明细里的等你处理块已删，别复活");

  // U-056：额度页分类改名，对仗且不说「有日额度」
  const limitsHtml = modal.slice(limits, detail);
  assert.match(limitsHtml, /计日有数/, "有日额度组应改名「计日有数」");
  assert.match(limitsHtml, /限流无额/, "不限额组应改名「限流无额」");
  assert.doesNotMatch(limitsHtml, /有日额度|不限额 \/ 无公开日额度/, "旧分类名不该残留");

  // U-054：四个页签砍到两个——额度（默认）+ 明细
  for (const pane of ["limits", "detail"]) {
    assert.match(modal, new RegExp('data-pane="' + pane + '"'), "缺少页签面板 " + pane);
  }
  for (const pane of ["jobs", "models", "quota"]) {
    assert.doesNotMatch(modal, new RegExp('data-pane="' + pane + '"'), "旧页签面板 " + pane + " 应删除");
  }
  // 默认页签是「额度」，且不再 hidden
  assert.match(modal, /aria-selected="true" data-tab="limits"/, "额度应是默认页签");
  assert.match(modal, /<div class="dq-pane" data-pane="limits">/, "额度页默认显示，不该 hidden");
  // 调试开关收进默认收起的高级折叠区
  assert.match(modal, /<details class="dq-advanced">/, "缺高级折叠区");
  assert.ok(modal.indexOf('id="dailyModels"') > modal.indexOf('class="dq-advanced"'), "模型顺序应在高级折叠区内");
  assert.ok(modal.indexOf('id="dailyRun"') > modal.indexOf('class="dq-advanced"'), "跑一轮按钮应在高级折叠区内");
  // 旧解释句一行都不许留
  for (const s of ["dqHeroNote", "dailySummary", "走的都是免费额度", "都检查过了，没有新活", "等你确认才转正"]) {
    assert.ok(!modal.includes(s), "解释性文字仍残留：" + s);
  }
});

test("U-058：逐模型行单品牌 logo +「品牌-模型」+ 已调用/·/剩余对齐，neurons 折算成次", () => {
  const src = MOBILE_HTML;
  // 只留品牌 logo：模型 logo 映射表必须撤掉，换成纯名字的 QUOTA_MODEL_NAMES
  assert.match(src, /QUOTA_SITE_ICONS = \{/, "缺品牌图标映射");
  assert.match(src, /QUOTA_MODEL_NAMES = \{/, "缺模型短名映射");
  assert.doesNotMatch(src, /QUOTA_MODEL_ICONS/, "模型 logo 映射应撤掉，别复活");
  assert.match(src, /\.dq-mark\{width:14px;height:14px/, "图标尺寸必须统一");
  assert.match(src, /\.dq-mark svg\{width:14px;height:14px/, "图形尺寸必须统一");
  assert.match(src, /background:transparent/, "logo 不许带灰底阴影，只要图标本身");
  assert.match(src, /name\.appendChild\(mark\(site, 'site'\)\)/, "品牌 logo 必须在最前");
  assert.match(src, /el\('span', 'dq-limit-model', \(site\.short \|\| '\?'\) \+ '-' \+ model\.short\)/, "名称必须写成 品牌-模型");
  // OpenRouter 不许再显示 free——openrouter/free 是免费路由器不是模型
  assert.match(src, /'openrouter-free': \{ short: '自动路由'/, "OpenRouter 行要写「自动路由」别说 free");
  // 三列对齐
  assert.match(src, /\.dq-limit-row\{display:grid;grid-template-columns:minmax\(0,1fr\) 74px 6px 96px/, "行内列宽必须固定，已调用/·/剩余才会对齐");
  assert.match(src, /box\.appendChild\(el\('span', 'dq-limit-num', '已调用 ' \+ calls \+ ' 次'\)\)/, "已调用单独一列");
  assert.match(src, /box\.appendChild\(el\('span', 'dq-limit-sep', left \? '·' : ''\)\)/, "间隔点单独一列");
  assert.match(src, /box\.appendChild\(leftCell\)/, "剩余单独一列");
  // neurons 行内折算成「次」，真实池子数进悬浮说明
  assert.match(src, /return \{ n: Math\.floor\(Number\(pool\.remaining\) \/ avg\), avg: avg \}/, "缺 neurons→次 折算");
  assert.match(src, /return '剩余约 ' \+ pc\.n \+ ' 次'/, "neurons 池行内要显示 约N次");
  assert.match(src, /剩余按本窗口平均每次 ' \+ fmt\(pc\.avg\) \+ ' neurons 折算/, "悬浮说明要写清折算口径");
  assert.match(src, /池子按官方 UTC 日重置（北京 08:00）/, "共享池剩余要写清重置窗口");
  assert.match(src, /本行「已调用」按北京时间 0 点起统计/, "两种时间口径必须说明，不然 9975 看着像算错");
  // 共享池：成员行共用池子剩余，不再插池子行；共池小标按品牌色
  assert.doesNotMatch(src, /dq-limit-pool/, "单独共享池行必须删掉");
  assert.match(src, /el\('span', 'dq-limit-share ' \+ m\.shared_group, '共池'\)/, "共享行应有按池子着色的「共池」小标");
  assert.match(src, /\.dq-limit-share\.radeon\{background:rgba\(237,28,36/, "Radeon 共池小标用品牌红浅底");
  assert.match(src, /\.dq-limit-share\.workersai\{background:rgba\(243,128,32/, "Cloudflare 共池小标用品牌橙浅底");
});

test("U-053：所有弹窗纯白实色卡片 + 背景模糊不缩放", () => {
  const src = MOBILE_HTML;

  // 卡片：纯白实色，不许再走玻璃（半透明叠灰遮罩会发灰）
  const card = /\.modal-card\{\s*background:var\(--card\);\s*-webkit-backdrop-filter:none;backdrop-filter:none;/.exec(src);
  assert.ok(card, "弹窗卡片应是 --card 实色且关掉 backdrop-filter");

  // 玻璃只留给 sheet / drawer，不许再把 .modal-card 拖回去
  const glass = /\.sheet,\.drawer\{\s*background:var\(--glass\);/.exec(src);
  assert.ok(glass, "sheet / drawer 保留玻璃，别误伤");
  assert.doesNotMatch(src, /\.modal-card,\.sheet,\.drawer\{\s*background:var\(--glass\)/,
    "弹窗卡片不能和 sheet / drawer 一起吃玻璃");

  // 遮罩：灰色半透明撤掉，改成极淡一层 + 遮罩自身 backdrop-filter 模糊（不缩放）
  assert.match(src, /-webkit-backdrop-filter:blur\(5px\);backdrop-filter:blur\(5px\);[\s\S]{0,40}\.modal\.on\{display:flex\}/,
    "模糊要放在遮罩层自己身上");
  assert.doesNotMatch(src, /\.modal\{[\s\S]{0,200}background:rgba\(20,22,28,\.35\)/,
    "旧的灰色半透明遮罩必须清掉");

  // U-055：绝不能给 #app 加 filter —— 横屏 fixed 的 .tpage 会被拽偏
  assert.doesNotMatch(src, /body\.modal-open #app\{filter:/,
    "#app 上不许有 filter，否则横屏今天列错位");

  // 统一开关：一处观察者覆盖所有弹窗，含原生 <dialog>
  assert.match(src, /querySelector\('\.modal\.on, dialog\.modal\[open\]'\)/,
    "要同时监听 class 弹窗与原生 dialog");
});

test("U-041：应用内横幅三档淡色一次一条，通知推送板块已删", () => {
  const src = MOBILE_HTML;
  // 设置里不再有通知推送
  assert.doesNotMatch(src, /id="pushFold"/, "通知推送板块已删");
  assert.doesNotMatch(src, /开启通知推送|pushIosNote|loadPush/);
  assert.doesNotMatch(src, /pushFold:/, "FOLD_LOADERS 不再有 pushFold");
  // 三档淡色，只用 token 不写死刺眼色
  assert.match(src, /\.intake-banner\.lv-err\{background:var\(--btn-danger-bg\)/, "失败用淡红");
  // 2026-12-02 令牌 v2.0：淡黄 #FBF6E9 转正为 --st-wait-bg，值不变
  assert.match(src, /\.intake-banner\.lv-wait\{background:var\(--st-wait-bg\)/, "待确认用淡黄（--st-wait-bg）");
  assert.match(src, /--st-wait-bg:#FBF6E9/, "淡黄令牌值仍是 #FBF6E9，不许换色");
  assert.match(src, /\.intake-banner\.lv-ask\{background:var\(--btn-tint-bg\)/, "需回答用淡蓝");
  // 一次一条：优先级链 红→黄→蓝，且只有一处 add('on')
  const iFail = src.indexOf("else if (fail || localIntakeNotice)");
  const iWait = src.indexOf("} else if (wait) {", iFail);
  const iCard = src.indexOf("card_total", iWait);
  const iTodo = src.indexOf("todo_total", iCard);
  assert.ok(iFail > 0 && iWait > iFail && iCard > iWait && iTodo > iCard, "失败>待确认>需回答的优先级链");
  assert.match(src, /b\.classList\.add\('on'\);/, "横幅一次只显示一条");
  // 跳转目标：intake / cards / answer
  for (const t of ["intake", "cards", "answer"]) {
    assert.match(src, new RegExp("noticeTarget === '" + t + "'"), "横幅要能跳到 " + t);
  }
});

test("U-039：升级记录无导语，日期与条数同行，颜色字号照旧", () => {
  const src = MOBILE_HTML;
  // 导语不再渲染
  assert.doesNotMatch(src, /cl\.intro/, "开头那段注释已删，不再渲染 intro");
  // 日期行：lg-date + lg-count 放在同一行，不再有「· 北京时间」
  assert.match(src, /dayLine\.appendChild\(el\('span', 'lg-date'/, "日期仍是黑色大字");
  assert.match(src, /dayLine\.appendChild\(el\('span', 'lg-count', '共 ' \+ d\.items\.length \+ ' 条'\)/, "条数在日期同一行");
  assert.doesNotMatch(src, /' 条 · 北京时间'/, "北京时间四个字已删");
  // 颜色字号不动：日期继承原色、条数仍是 11.5px 灰字
  // 2026-12-02 设计令牌 v2.0：15px / 11.5px 改为引用 --fs-15 / --fs-12，视觉值不变（令牌值仍是 15px / 12px，差 0.5px 由 12 档吸收）
  assert.match(src, /\.lg-day\{[^}]*?font-size:var\(--fs-15\)/, "日期字号不变（15px）");
  // 日期颜色是继承来的黑（不许被改成 ink2/ink3 灰）
  const dayRule = /\.lg-day\{([^}]*)\}/.exec(src);
  assert.ok(dayRule, "找不到 .lg-day 规则");
  assert.doesNotMatch(dayRule[1], /color:var\(--ink2\)|color:var\(--ink3\)/, "日期必须仍是黑色，不许改灰");
  assert.match(src, /\.lg-count\{font-size:var\(--fs-12\);font-weight:400;color:var\(--ink3\)\}/, "条数仍是灰色小字");
  // 构建产物导语也必须为空
  const content = fs.readFileSync(new URL("../src/changelog-content.js", import.meta.url), "utf8");
  assert.match(content, /"intro":""/, "构建产物 intro 必须为空");
});

test("四个隐藏死面板已删除，云端编排死代码一并清掉", () => {
  const html = drawerHtml();
  ["insightFold", "timelineFold", "moduleFold", "uiFold"].forEach((id) => {
    assert.doesNotMatch(html, new RegExp('id="' + id + '"'), id + " 应从 DOM 删除");
  });
  assert.doesNotMatch(MOBILE_HTML, /PANEL_DEFS|applyPanels|loadUiConfig|ui-config\/pending/);
  assert.doesNotMatch(MOBILE_HTML, /insightFold:|timelineFold:|moduleFold:|uiFold:/);
});

test("U-059：触屏可展开说明、魔搭写余额、新窗口态、未动用收起、昨天对比、数据截至", () => {
  const src = MOBILE_HTML;
  // ① hover 失明：说明行点击展开，跨整行 grid
  assert.match(src, /hintNode\(hint, tag\)/, "共池标必须能点开说明（触屏没有 hover）");
  assert.match(src, /hintNode\(hint, leftCell\)/, "剩余数必须能点开说明");
  assert.match(src, /\.dq-limit-hint\{grid-column:1\/-1/, "说明行要跨整行，不能挤进最后一列");
  // ② 魔搭是官方余额（含长期魔粒、滚动 24h），不许写「剩余」误导成 250-已用
  assert.match(src, /return '余额 ' \+ fmt\(official\)/, "魔搭行应写「余额」不写「剩余」");
  assert.match(src, /if \(m\.key === 'modelscope-free'\) return '余额 '/, "魔搭必须在通用兜底之前分支出去");
  // ③ 新窗口（已用 0）没有平均消耗，直说「新窗口」而不是跳回 neurons
  assert.match(src, /新窗口 · 尚无消耗/, "池子窗口刚开始必须写「新窗口 · 尚无消耗」");
  // ④ 0 调用的限流模型收成一句
  assert.match(src, /其余 ' \+ idleUncapped\.length \+ ' 个未动用/, "未动用模型必须收成一句");
  assert.match(src, /收起未动用模型/, "点开后要能收起");
  // ⑥ 顶部：删「今天 · 北京时间」；U-062：Owner 定格式「数据截至15:18 · 昨天调用258」
  assert.doesNotMatch(src, /次调用（今天 · 北京时间）/, "这句没信息量，删了别回来");
  assert.match(src, /id="dqMeta"/, "U-062：hero 行尾 meta 位（截至+昨天合成一个 span）");
  assert.match(src, /'数据截至' \+ d\.as_of/, "U-062：数据截至无空格");
  assert.match(src, /'昨天调用' \+ y/, "U-062：昨天有数才显示，0 不写，格式「昨天调用N」");
  assert.match(src, /metaTxt\.push\('昨天调用' \+ y\)/, "U-062：昨天 0 不显示");
  assert.match(src, /metaTxt\.join\(' · '\)/, "U-062：两段用中间点相连，单独一段不带点");
  assert.doesNotMatch(src, /id="dqAsOf"|id="dqYday"/, "旧的双 span 写法（dqAsOf/dqYday）要删干净");
  assert.match(src, /model_calls_yesterday/, "后端必须带昨日总数");
  assert.match(src, /as_of/, "后端必须带快照时刻");
});

test("U-062：明细页九项修复（intent字段/口径统一/删重复/防连点/无新活折叠）", () => {
  const src = MOBILE_HTML;
  const batchSrc = readFileSync(new URL('../src/daily-batch.js', import.meta.url), 'utf8');
  // ① 后端 KV 补写 accuracy，前端兜底读 acc——字段错位曾让意图复核永远「今天未跑」
  assert.match(batchSrc, /acc, accuracy: acc/, "daily-batch 必须两个键名都写");
  assert.match(src, /typeof it\.acc === 'number' \? it\.acc : null/, "前端要对旧缓存做 acc 兜底");
  // ② 魔搭重测并入意图块并写明口径，夜间产出不再单报「意图对照」
  assert.match(src, /魔搭重测 /, "意图块要含魔搭重测行");
  assert.match(src, /两条通道各测一遍/, "必须说清两个百分比为什么各测各的");
  assert.doesNotMatch(src, /'意图对照 ' \+ im2\.hit/, "夜间产出里的旧意图对照行要删");
  // ④ 明细模型行按额度页口径：共池剩约N次 / 余额 / $，不再裸 neurons
  assert.match(src, /return '共池剩约' \+ Math\.floor/, "共享池剩余要折算次数");
  assert.match(src, /return '余额' \+ dNum\(m\.official_remaining\) \+ '·官方'/, "魔搭写余额·官方");
  assert.doesNotMatch(src, /'：' \+ \(m\.used \|\| 0\) \+ ' \/ ' \+ m\.limit/, "旧的 135 / 250 次 裸写法要清干净");
  assert.doesNotMatch(src, /· 官方 ' \+ m\.official_remaining/, "旧的「· 官方 164」裸写法要清干净");
  // ⑤ 无新活折叠 + 有产出排前
  assert.match(src, /其余 ' \+ quiet\.length \+ ' 件今天没派上新活/, "无新活要收成一句可点开");
  assert.match(src, /produced\.sort/, "有产出的要按产出排序");
  // ⑥ 补译名
  assert.match(src, /name_equiv:'人名等价检查', interview_refresh:'访谈题更新'/, "批量顺序不许再露裸 key");
  // ⑦ 跑一轮预算提示
  assert.match(src, /用免费额度跑一轮（≤20 次调用）/, "按钮上要写预算");
  assert.match(src, /id="dailyRunNote"/, "缺池子余量提示行");
  // ⑧ 防连点
  assert.match(src, /var orderBusy = false;/, "调序/清冷却共用的忙碌闸");
  assert.match(src, /if \(orderBusy\) return;/, "请求期间按钮点击必须被吞掉");
  // ⑨ 读取中状态
  assert.match(src, /'读取中…'/, "打开明细先标读取中");
});

test("硬编码账号条删除，折叠图标语义统一为 caret", () => {
  const html = drawerHtml();
  assert.doesNotMatch(html, /王磊|set-avatar|set-who|setConnInline/);
  assert.doesNotMatch(html, /class="ext"|↗/, "不应再有伪外链图标");
  // U-032：使用说明 / 升级记录改成「进入型」条目（右侧 ›），不再是假折叠
  assert.match(html, /id="guideEntry"[\s\S]{0,200}class="chev"/, "使用说明应是进入型条目");
  assert.match(html, /id="logEntry"[\s\S]{0,200}class="chev"/, "升级记录应是进入型条目");
  assert.doesNotMatch(html, /id="guideFold"/, "使用说明不应再是折叠块");
  assert.doesNotMatch(html, /guideLogBtn/, "升级记录已独立成行，弹窗标题栏不再挂跳转按钮");
  assert.match(html, /id="factFold"[\s\S]{0,200}class="caret"/, "一页小抄应统一为 caret");
});

test("电脑任务看板整块删除，任务入口只用常驻任务按钮", () => {
  const html = drawerHtml();
  assert.doesNotMatch(html, /id="bigFold"|id="bigTasks"/, "电脑任务面板应删除");
  assert.doesNotMatch(html, /<span>电脑任务<\/span>|<span>后台任务<\/span>/);
  assert.doesNotMatch(MOBILE_HTML, /function loadBigTasks/);
  assert.match(MOBILE_HTML, /id="btnTasks" class="rail-btn"/, "任务入口仍走常驻按钮");
});

test("设置全部取消分组、平铺展示", () => {
  const html = drawerHtml();
  assert.doesNotMatch(html, /class="set-group"/, "不应再有分组标题");
  assert.doesNotMatch(MOBILE_HTML, /var SET_GROUPS|SET_GROUPS\.forEach/);
  assert.match(MOBILE_HTML, /var SET_ORDER = \[[\s\S]*?'keyFold'[\s\S]*?\]/, "仍有平铺顺序定义");
  // 数据增补板块已退役：入口移到主页「＋」面板的「增补文件」
  assert.doesNotMatch(html, /id="uploadFold"/);
  assert.match(MOBILE_HTML, /id="btnPlus"/);
  assert.match(MOBILE_HTML, /id="fileInput"/);
  assert.doesNotMatch(MOBILE_HTML, /id="catSheet"/, "分类已全自动，不再有分类 sheet");
});

test("U-044 / U-052：设置只留 6 项，曲线/查漏/联动/每日额度已搬走", () => {
  const order = /var SET_ORDER = \[([\s\S]*?)\];/.exec(MOBILE_HTML);
  assert.ok(order, "找不到 SET_ORDER");
  const ids = Array.from(order[1].matchAll(/'([^']+)'/g), (m) => m[1]);
  assert.deepEqual(ids, ["guideEntry", "logEntry", "keyFold", "archiveFold", "exportFold", "factFold"]);
  assert.doesNotMatch(MOBILE_HTML, /var SET_ORDER = \[[\s\S]*?'(recallEntry|lifeCurveFold|crossLinkFold)'/);
  const health = MOBILE_HTML.indexOf('id="thealthSec"');
  const rec = MOBILE_HTML.indexOf('id="trecSec"');
  const curve = MOBILE_HTML.indexOf('id="lifeCurveFold"');
  assert.ok(health > 0 && curve > health && curve < rec, "曲线应在健康卡内");
  const gap = MOBILE_HTML.indexOf('id="tgapSec"');
  const gapList = MOBILE_HTML.indexOf('id="tgapList"');
  const event = MOBILE_HTML.indexOf('id="teventSec"');
  const recall = MOBILE_HTML.indexOf('id="recallEntry"');
  const cross = MOBILE_HTML.indexOf('id="crossLinkFold"');
  assert.ok(gap > 0 && recall > gap && recall < gapList, "查漏入口应在几件事内且在列表前");
  assert.ok(event > 0 && cross > event, "多维联动应在确认事件内");
});

test("U-045：六块待处理收进一张「等你处理」卡，内部保留锚点", () => {
  const wrap = MOBILE_HTML.indexOf('id="tpendingSec"');
  // U-046 后 tpendingSec 之后紧邻的是系统健康卡（妙想已并入记录卡，不再是边界）
  const next = MOBILE_HTML.indexOf('id="tsysSec"');
  assert.ok(wrap > 0 && next > wrap, "找不到等你处理卡");
  for (const id of ["tcardSec", "teventSec", "tdecSec", "tintSec", "tgapSec", "ttodoSec"]) {
    const i = MOBILE_HTML.indexOf('id="' + id + '"');
    assert.ok(i > wrap && i < next, id + " 应在等你处理卡内");
  }
  const order = ["tcardSec", "teventSec", "tdecSec", "tintSec", "tgapSec", "ttodoSec"]
    .map((id) => MOBILE_HTML.indexOf('id="' + id + '"'));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "顺序应为 要拍板 → 要回答 → 要做");
  assert.match(MOBILE_HTML, /id="tpendingN"/, "总数徽标");
  for (const id of ["pendLabelDecide", "pendLabelAnswer", "pendLabelDo"]) {
    assert.match(MOBILE_HTML, new RegExp('id="' + id + '"'), "缺分组标签 " + id);
  }
  assert.match(MOBILE_HTML, /tFold\('tpendingSec', 'tpendingToggle'\)/);
});

test("「带走我的数据」改名为「导出数据」", () => {
  const html = drawerHtml();
  assert.match(html, /id="exportFold"/);
  assert.match(html, /<span>导出数据<\/span>/);
  assert.doesNotMatch(html, /带走我的数据/);
});

test("连接状态行与版本号并排在设置底部", () => {
  const html = drawerHtml();
  assert.match(html, /class="set-foot"[^>]*>.*id="conn".*id="verLine"/, "状态与版本号应同处底部容器");
  assert.match(MOBILE_HTML, /\.set-foot\{[^}]*display:flex/);
  assert.doesNotMatch(MOBILE_HTML, /insertBefore\(conn, titles\[0\]\)/);
});

test("访问密钥：未连接是输入框+连接；已连接只留复制密钥/退出登录两按钮", () => {
  assert.match(MOBILE_HTML, /id="keyFold"/);
  assert.doesNotMatch(MOBILE_HTML, /id="keyManage"/, "不再有游离的管理入口");
  assert.doesNotMatch(MOBILE_HTML, /body\.has-key/, "不应再靠 body.has-key 隐藏整块");
  assert.doesNotMatch(MOBILE_HTML, /🔑/, "设置里不应再出现钥匙 emoji");
  assert.match(MOBILE_HTML, /id="keyState"/, "标题行应显示连接状态");
  assert.match(MOBILE_HTML, /st\.textContent = activeKey \? '已连接' : '未连接'/, "状态文字应随密钥切换");
  // U-040：两块内容按连接状态互斥
  assert.match(MOBILE_HTML, /id="keyUnlinked"[\s\S]{0,200}id="key"/, "未连接块是输入框");
  assert.match(MOBILE_HTML, /id="keyLinked"[\s\S]{0,200}id="keyCopy"[\s\S]{0,200}id="keyClear"/, "已连接块只有两按钮");
  assert.match(MOBILE_HTML, /un\.hidden = !!activeKey/, "已连接时隐藏输入框块");
  assert.match(MOBILE_HTML, /lk\.hidden = !activeKey/, "未连接时隐藏管理块");
  // 注释性语句删除
  assert.doesNotMatch(MOBILE_HTML, /密钥只存在这台设备/, "注释性文字已删");
  assert.doesNotMatch(MOBILE_HTML, /id="keyHint"/);
  // 退出登录＝淡红按钮 + 二次确认弹窗
  assert.match(MOBILE_HTML, /id="keyClear" class="btn danger-soft"[^>]*>退出登录</, "退出登录用淡红按钮");
  assert.match(MOBILE_HTML, /id="logoutModal"/, "要有二次确认弹窗");
  assert.match(MOBILE_HTML, /id="logoutConfirm"[\s\S]{0,80}确认退出/, "确认按钮写确认退出");
  assert.doesNotMatch(MOBILE_HTML, /keyClear'\)[\s\S]{0,120}window\.confirm/, "不再用系统 confirm");
  assert.match(MOBILE_HTML, /function applyKeyVisibility/);
  assert.match(MOBILE_HTML, /function arrangeSettings/);
});

test("连接状态只写一处，不再有账号副标题", () => {
  assert.match(MOBILE_HTML, /function setConn\(text\) \{\s*\$\('conn'\)\.textContent = text;\s*\}/);
  assert.doesNotMatch(MOBILE_HTML, /setConnInline/);
});

test("U-046：展示层去重——运动/妙想内嵌，状态行进系统健康", () => {
  const idx = (s) => MOBILE_HTML.indexOf(s);
  // 运动不再是独立卡片：texerciseSec 是 thealthSec 内的 .tsub，且不再是 <section class="tsec">
  assert.doesNotMatch(MOBILE_HTML, /<section class="tsec" id="texerciseSec"/, "运动应并入健康卡");
  assert.match(MOBILE_HTML, /class="tsub" id="texerciseSec"/, "运动应是健康卡内的次级小注");
  assert.ok(idx('id="thealthSec"') < idx('id="texerciseSec"') && idx('id="texerciseSec"') < idx('id="trecSec"'), "运动应在健康卡内");

  // 妙想同理并入记录卡
  assert.doesNotMatch(MOBILE_HTML, /<section class="tsec" id="tideasSec"/, "妙想应并入记录卡");
  assert.match(MOBILE_HTML, /class="tsub" id="tideasSec"/, "妙想应是记录卡内的次级小注");
  assert.ok(idx('id="trecSec"') < idx('id="tideasSec"') && idx('id="tideasSec"') < idx('id="tpendingSec"'), "妙想应在记录卡内");

  // 后台状态行并入系统健康卡的折叠体
  assert.ok(idx('id="tsysSec"') < idx('id="tstatus"'), "状态行应在系统健康卡内");
  assert.doesNotMatch(MOBILE_HTML, /<\/section>\s*<div class="tstatus"/, "状态行不应挂在页面最底部");
});

test("U-049：「一眼」信息中心——天气 + 昨晚汇报，四句砍到两句", () => {
  const idx = (s) => MOBILE_HTML.indexOf(s);

  // ① 标题：页面叫「今天」，板块不能重名，叫「一眼」
  assert.match(MOBILE_HTML, /<span class="tlabel">一眼<\/span>/, "信息中心标题应为「一眼」");
  assert.doesNotMatch(MOBILE_HTML, /<span class="tlabel">四句话<\/span>/, "「四句话」这个名字要消失");
  assert.doesNotMatch(MOBILE_HTML, /<span class="tlabel">整理<\/span>/, "「整理」卡已解散");

  // ② 今日天气行 + 额度行都在卡内，且在四句之前
  assert.match(MOBILE_HTML, /class="tglance" id="tglanceWeather"/, "缺天气行");
  assert.match(MOBILE_HTML, /class="tglance tglance-link" id="tglanceQuota"/, "缺可点击的额度行");
  assert.ok(idx('id="tglanceWeather"') < idx('id="tfourList"'), "天气应在四句之前");
  assert.ok(idx('id="tglanceQuota"') < idx('id="tfourList"'), "额度行应在四句之前");
  assert.match(MOBILE_HTML, /\.tglance\{/, "缺 tglance 样式");
  assert.match(MOBILE_HTML, /function tLoadGlance\(\)/, "缺 tLoadGlance");
  assert.match(MOBILE_HTML, /api\('\/m\/api\/glance'\)/, "应拉 /m/api/glance");

  // ③ 四句砍到两句在 home-four.test.mjs 里测（那段代码在 lifeos-kit.js，不在这份 HTML）
});

test("U-050 / U-052：「额度」块——今天总调用次数 + 产出，整行点开每日额度，建议搬进弹窗", () => {
  const idx = (s) => MOBILE_HTML.indexOf(s);

  // 旧的三行结构必须清干净
  for (const s of ['id="tglanceNight"', 'id="tglanceNightV"', 'id="tglanceTip"', 'tglance-tip']) {
    assert.ok(!MOBILE_HTML.includes(s), "旧结构仍残留：" + s);
  }
  assert.doesNotMatch(MOBILE_HTML, /<span class="tlabel">昨晚<\/span>/, "「昨晚」不再是卡上标签");

  // 卡上只有「额度」一个标签，值里先今天调用次数、后产出
  assert.match(MOBILE_HTML, /<span class="tglance-k">额度<\/span>/, "标签应叫「额度」");
  assert.ok(idx('id="tglanceQuotaPct"') < idx('id="tglanceQuotaOut"'), "先调用次数，再产出内容");
  assert.match(MOBILE_HTML, /\.tglance-pct\{[^}]*tabular-nums/, "数字要等宽");

  // 整行点击 → 打开现有每日额度弹窗
  assert.match(MOBILE_HTML, /if \(rowQ\) rowQ\.addEventListener\('click', function \(\) \{ openQuotaModal\(\); \}\)/,
    "点额度行应一步到位开每日额度弹窗");

  // U-069：卡上报 D1 读写小环（按剩余量分档着色）+ 第二行模型调用 + 产出
  assert.match(MOBILE_HTML, /class="d1m"/, "卡上应有 D1 读写小环容器");
  assert.match(MOBILE_HTML, /d1Meter\('d1m-r', '读', pr\)/, "应有读环");
  assert.match(MOBILE_HTML, /d1Meter\('d1m-w', '写', pw\)/, "应有写环");
  assert.match(MOBILE_HTML, /\.d1m-good\{--d1c:#2f9e6f\}/, "剩余充足应是绿色");
  assert.match(MOBILE_HTML, /\.d1m-warn\{--d1c:#d9a227\}/, "剩余偏少应是黄色");
  assert.match(MOBILE_HTML, /\.d1m-bad\{--d1c:#d24b4b\}/, "剩余见底应是红色");
  assert.match(MOBILE_HTML, /v >= 60 \? 'd1m-good' : \(v > 20 \? 'd1m-warn' : 'd1m-bad'\)/, "分档阈值应是 60 / 20");
  assert.match(MOBILE_HTML, /conic-gradient/, "环填充应来自 conic-gradient");
  assert.match(MOBILE_HTML, /\.d1m-n\{font-variant-numeric:tabular-nums\}/, "数字不搞特殊字号字重");
  assert.match(MOBILE_HTML, /'模型调用 ' \+ calls \+ ' 次'/, "卡上应报今天总调用次数");
  assert.match(MOBILE_HTML, /d1Text \+ '<br>' \+ callText/, "模型调用换到第二行");
  assert.match(MOBILE_HTML, /model_calls_today/, "总数应与弹窗同源");
  assert.doesNotMatch(MOBILE_HTML, /tglance-tip|额度 \d+\/\d+|榨干百分比/, "旧百分比文案清干净");
  assert.match(MOBILE_HTML, /data-tab="limits"/, "弹窗应有模型额度页签");
  assert.match(MOBILE_HTML, /已调用 ' \+ calls \+ ' 次'/, "不限额模型只报已调用次数，不报剩余");

  // 建议搬进弹窗，拿不到就收起
  const modal = quotaModalHtml();
  assert.match(modal, /id="dqGlanceTipBox"/, "弹窗里缺建议容器");
  assert.ok(idx('id="dqGlanceTipBox"') > idx('id="quotaModal"'), "建议容器应在弹窗内");
  assert.ok(idx('id="dqGlanceTipBox"') < idx('class="dq-task-sec"'), "建议应在两张清单之前");
  assert.match(MOBILE_HTML, /if \(n && n\.tip\) \{ tipEl\.textContent = n\.tip; tipBox\.hidden = false; \}/,
    "建议拿到才显示，拿不到就收起");
  assert.match(MOBILE_HTML, /else tipBox\.hidden = true;/, "没建议时整块收起");
});

test("U-048：综合并进信息中心，简报独立放最底", () => {
  const idx = (s) => MOBILE_HTML.indexOf(s);

  // ② 综合并进 tfourSec：tsynSec 是卡内子块，不再是独立 section
  assert.doesNotMatch(MOBILE_HTML, /<section class="tsec" id="tsynSec"/, "综合不应再单独成卡");
  assert.ok(idx('id="tfourSec"') < idx('id="tsynSec"') && idx('id="tsynSec"') < idx('id="thealthSec"'), "综合应在「一眼」卡内");
  assert.match(MOBILE_HTML, /class="syn-sub-h"/, "综合子块要有分隔线小标题");
  assert.match(MOBILE_HTML, /\.syn-sub-h\{/, "缺 syn-sub-h 样式");

  // ③ 简报回到独立卡，且是今天页最后一张内容卡（系统健康之前）
  assert.match(MOBILE_HTML, /<section class="tsec" id="tdigestSec" hidden>/, "简报应是独立卡");
  assert.ok(idx('id="tpendingSec"') < idx('id="tdigestSec"'), "简报应在等你处理之后");
  assert.ok(idx('id="tdigestSec"') < idx('id="tsysSec"'), "简报应排在系统健康之前（内容最后一张）");
  assert.equal(MOBILE_HTML.split('id="tdigestSec"').length - 1, 1, "简报块只能有一处");

  // ④ 显隐各自管：综合只看自己，简报不再牵动它
  assert.match(MOBILE_HTML, /sec\.hidden = !tSynHas;/, "综合子块只按自己有无内容显隐");
  assert.doesNotMatch(MOBILE_HTML, /tDigestHas/, "简报不再参与综合的联合显隐");

  // 今天页仍是 6 张卡：一眼 / 健康 / 记录 / 等你处理 / 简报 / 系统健康
  const cards = (MOBILE_HTML.match(/<section class="tsec[^"]*" id="(t\w+Sec)"/g) || [])
    .map((s) => (s.match(/id="(\w+)"/) || [])[1]);
  assert.deepEqual(cards, ["tfourSec", "thealthSec", "trecSec", "tpendingSec", "tdigestSec", "tsysSec"]);
});

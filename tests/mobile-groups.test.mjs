// 2026-11-25 设置抽屉结构回归（原 2026-11-14 版本已重写）。
// 当前契约：账号条/隐藏死面板/空组全部删除；三组按「配置 → 数据操作 → 只读看板」组织；
// 折叠图标语义统一；密钥连接后隐藏、保留轻量管理入口；旧命名已清。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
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

test("「每日额度」在设置里只占一行入口，容器都搬进弹窗", () => {
  const html = drawerHtml();
  assert.match(html, /id="quotaEntry"[\s\S]{0,160}class="chev"/, "设置里应是进入型条目（右侧 ›）");
  assert.match(html, /id="quotaEntryN"/, "入口行应有待处理红数徽标");
  assert.doesNotMatch(html, /id="quotaFold"/, "折叠块已移除");
  assert.doesNotMatch(html, /id="quotaList"|id="costBox"/);
  const modal = quotaModalHtml();
  ["dailyJobs", "dailyDrainStages", "dqDoneN", "dqPendingN", "dailyModels", "dailyIntent", "dailyInsights", "dailyRun",
    "dailyDuty", "dailyDrainOrder", "dailyFindings", "dailyDrain", "quotaClose"]
    .forEach((id) => assert.ok(modal.includes('id="' + id + '"'), "弹窗缺少容器 " + id));
});

test("U-038：额度弹窗第一屏是两张清单，诊断按三页签分组", () => {
  const modal = quotaModalHtml();
  assert.match(MOBILE_HTML, /\.quota-modal \.modal-card\{max-height:85vh\}/, "弹窗高度要够，不能挤在 70vh");
  assert.match(MOBILE_HTML, /#quotaModal \.krow\{/, "U-036 的排版修正必须跟着容器搬进弹窗");
  assert.doesNotMatch(MOBILE_HTML, /#quotaFold/, "旧容器作用域要清干净，否则排版修复失效");
  const a = modal.indexOf('class="dq-hero"');
  const tabs = modal.indexOf('class="dq-tabs"');
  assert.ok(a > 0 && tabs > a, "找不到大数字与页签分界");
  const first = modal.slice(a, tabs);
  assert.match(first, /今天已执行/);
  assert.match(first, /榨干额度待执行/);
  assert.ok(first.indexOf('id="dailyJobs"') < first.indexOf('id="dailyDrainStages"'), "先已执行再待执行");
  assert.ok(!first.includes("调度细节"), "大数字和页签之间不该再有折叠块");
  for (const pane of ["jobs", "models", "quota"]) {
    assert.match(modal, new RegExp('data-pane="' + pane + '"'), "缺少页签面板 " + pane);
  }
  // 旧解释句一行都不许留
  for (const s of ["dqHeroNote", "dailySummary", "走的都是免费额度", "都检查过了，没有新活", "等你确认才转正"]) {
    assert.ok(!modal.includes(s), "解释性文字仍残留：" + s);
  }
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

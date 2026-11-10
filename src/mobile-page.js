// LifeOS mobile page (served by the Worker at /m).
// 极简版：单页对话 + 模型胶囊 + 任务抽屉 + 设置抽屉。
// 安全约定：所有动态内容一律走 textContent，绝不把个人档案拼成 HTML。
//
// 2026-11-04 重写：删除旧版四栏导航（记一笔 / AI 助理 / 档案库 / 我的）与
// 档案浏览、模型页、手册页，只保留"说一句就存，问一句就查"这一条主链路。
// 依赖的接口：/m/api/ping、/m/api/ai-chat、/m/api/tasks/list、/m/api/tasks/delete。

export const MOBILE_MANIFEST = {
  name: "LifeOS 手机入口",
  short_name: "LifeOS",
  start_url: "/m",
  scope: "/m",
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#ffffff",
  icons: [
    { src: "/m/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }
  ]
};

export const MOBILE_ICON = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">',
  '<rect width="180" height="180" rx="40" fill="#111827"/>',
  '<path d="M52 44h18v74h52v18H52z" fill="#f9fafb"/>',
  '<circle cx="132" cy="52" r="12" fill="#4D6BFE"/>',
  '</svg>'
].join("");

// 构建号：页面自愈用。改了它，手机上残留的旧页面下次打开会自动换新。
export const MOBILE_BUILD = "2026-11-10T12:52Z";

export const MOBILE_HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="LifeOS">
<meta name="lifeos-build" content="__LIFEOS_BUILD__">
<link rel="icon" href="/m/icon.svg" type="image/svg+xml">
<link rel="manifest" href="/m/manifest.webmanifest">
<title>LifeOS</title>
<style>
:root{
  --bg:#F7F8FA; --card:#FFFFFF; --ink:#14161C; --ink2:#5A6172; --ink3:#9AA0AE;
  --line:#ECEEF2; --soft:#EDEFF2; --blue:#4D6BFE;
  --green:#22A06B; --yellow:#D89614; --red:#E5484D;
  --ui:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif;
  --safe-b:env(safe-area-inset-bottom);
}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
html,body{height:100%}
body{
  margin:0;background:var(--bg);color:var(--ink);font-family:var(--ui);
  font-size:15px;line-height:1.6;
  display:flex;flex-direction:column;height:100dvh;overflow:hidden;
}
/* 顶栏 */
.top{
  flex:0 0 auto;height:52px;display:flex;align-items:center;justify-content:space-between;
  padding:0 8px;background:var(--card);border-bottom:1px solid var(--line);
  position:sticky;top:0;z-index:20;
}
.top h1{font-size:16px;font-weight:600;margin:0;letter-spacing:.2px}
/* 今天：全页唯一主动回报，一行，不占卡片 */
.today{
  flex:0 0 auto;display:block;
  padding:8px 16px 8px;background:var(--card);border-bottom:1px solid var(--line);
  font-size:13px;color:var(--ink2);line-height:1.4;
}
.today[hidden]{display:none}
.today-head{display:flex;align-items:center;gap:8px;min-height:20px}
.today .tdot{width:6px;height:6px;border-radius:50%;background:var(--blue);flex:0 0 auto}
.today[data-doc] .today-head{cursor:pointer}
.today .td-more{margin-left:auto;color:var(--ink3);font-size:16px;line-height:1}
.today-items{margin:2px 0 0 14px}
.ti{display:flex;align-items:baseline;gap:8px;padding:3px 0;cursor:pointer}
.ti .tt{flex:0 0 auto;color:var(--ink3);font-size:12px;font-variant-numeric:tabular-nums}
.ti .tx{color:var(--ink2);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#btnTasks{display:none}
.icon{
  border:0;background:none;font-size:18px;line-height:1;cursor:pointer;
  width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;
  color:var(--ink2);
}
.icon:active{background:var(--soft)}
.icon svg{width:22px;height:22px;display:block}
/* 对话区 */
.chat{
  flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;
  padding:20px 16px 8px;display:flex;flex-direction:column;gap:14px;
}
.empty{margin:auto;text-align:center;color:var(--ink3);padding:40px 24px}
.empty .t{font-size:15px;color:var(--ink2);margin:0}
.msg{display:flex;max-width:100%}
.msg.user{justify-content:flex-end}
.msg.ai{justify-content:flex-start}
.bubble{
  max-width:82%;padding:10px 14px;border-radius:16px;white-space:pre-wrap;
  word-break:break-word;overflow-wrap:anywhere;
}
.msg.user .bubble{background:var(--soft);color:var(--ink);border-bottom-right-radius:5px}
.msg.ai .bubble{background:transparent;color:var(--ink);padding-left:0;padding-right:0;max-width:92%}
.msg.ai .bubble .label{display:block;font-size:11px;color:var(--ink3);margin-bottom:4px}
/* 来源卡片 */
.src{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.src-card{border:1px solid var(--line);border-radius:12px;background:var(--card);padding:10px 12px}
.src-card .st{
  font-size:12.5px;font-weight:600;color:var(--ink2);margin-bottom:3px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.src-card .ss{
  font-size:12.5px;color:var(--ink3);line-height:1.5;
  display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;
}
.meta{font-size:11px;color:var(--ink3);margin-top:8px}
/* 等待中的三点动画 */
.detail-more{margin-top:6px;border-left:2px solid var(--line);padding-left:10px}
.detail-more summary{cursor:pointer;color:var(--ink3);font-size:13px;list-style:none}
.detail-more summary::-webkit-details-marker{display:none}
.detail-more summary:before{content:"▸ ";transition:transform .18s ease}
.detail-more[open] summary:before{content:"▾ "}
.detail-body{margin-top:6px;color:var(--ink2);font-size:14px;line-height:1.7;white-space:pre-wrap}
.typing{display:flex;align-items:center;gap:6px;padding:6px 0 8px;color:var(--ink3);font-size:13px}
.typing:after{content:"在翻档案";letter-spacing:.5px;animation:breath 2.4s ease-in-out infinite}
.typing i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.25;animation:tp 1.2s cubic-bezier(.4,0,.2,1) infinite}
.typing i:nth-child(2){animation-delay:.18s}
.typing i:nth-child(3){animation-delay:.36s}
@keyframes breath{0%,100%{opacity:.55}50%{opacity:.95}}
@keyframes tp{
  0%,70%,100%{opacity:.25;transform:translateY(0)}
  35%{opacity:.95;transform:translateY(-2px)}
}
/* 底部输入区 */
.dock{
  flex:0 0 auto;background:var(--card);border-top:1px solid var(--line);
  padding:8px 12px calc(10px + var(--safe-b));
}
/* 三天版：只留输入框；模型/角色/任务入口收进设置，不在首页出现 */
.ctrlrow{display:none}
.mode-chip{
  display:flex;align-items:center;gap:6px;max-width:62%;
  border:1px solid var(--line);border-radius:999px;background:var(--card);
  color:var(--ink2);font-family:inherit;font-size:12.5px;line-height:1;padding:7px 12px;
  cursor:pointer;outline:none;white-space:nowrap;overflow:hidden;
}
.mode-chip:active{background:var(--soft)}
.mode-chip .mc-dot{width:6px;height:6px;border-radius:50%;background:var(--green);flex:0 0 auto}
.mode-chip .mc-dot.paid{background:var(--yellow)}
.mode-chip .mc-name{color:var(--ink);font-weight:var(--fw-strong)}
.mode-chip .mc-sep{color:var(--ink3)}
.mode-chip .mc-caret{color:var(--ink3);font-size:10px;margin-left:2px}
.spacer{flex:1}
.plus-chip{
  flex:0 0 auto;width:34px;height:34px;border-radius:50%;border:1px solid var(--line);
  background:var(--card);color:var(--ink2);font-size:18px;line-height:1;cursor:pointer;
  display:flex;align-items:center;justify-content:center;
}
.plus-chip:active{background:var(--soft)}
/* 底部动作面板（＋ 与 AI 模式共用） */
.sheet{
  position:fixed;left:0;right:0;bottom:0;z-index:65;transform:translateY(102%);
  transition:transform .34s var(--spring-sheet);
  background:var(--float);border-radius:18px 18px 0 0;
  box-shadow:0 -8px 30px rgba(20,22,28,.14);
  padding:6px 16px calc(14px + var(--safe-b));max-height:76vh;overflow-y:auto;
}
.sheet.on{transform:translateY(0)}
.sheet-grab{width:38px;height:4px;border-radius:999px;background:var(--soft);margin:4px auto 8px}
.sheet-h{font-size:12px;color:var(--ink3);padding:12px 2px 4px;font-weight:var(--fw-strong)}
.sheet-row{
  display:flex;align-items:center;justify-content:space-between;gap:10px;
  padding:12px 2px;border-bottom:1px solid var(--line);font-size:14.5px;color:var(--ink);
  cursor:pointer;background:none;border-left:0;border-right:0;border-top:0;width:100%;
  font-family:inherit;text-align:left;
}
.sheet-row:last-child{border-bottom:0}
.sheet-row .sr-sub{font-size:12px;color:var(--ink3);margin-top:2px}
.sheet-row .sr-check{color:var(--blue);font-size:15px;flex:0 0 auto}
.sheet-row.on{color:var(--blue)}
/* 理解条 */
.und{display:inline-flex;align-items:center;gap:6px;margin-bottom:6px}
.und-tag{
  font-size:11px;color:var(--ink2);background:var(--soft);border-radius:999px;
  padding:3px 9px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;
}
.und-tag.on{background:var(--blue);color:#fff}
.cite{font-size:11.5px;color:var(--ink3);margin-top:6px;cursor:pointer;text-decoration:underline dotted}
/* 升级记录：未读小圆点 + 分类标签（类名用 ASCII，避免中文选择器的兼容麻烦） */
.ndot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--red);
  margin-left:6px;vertical-align:2px}
.lg-kind{display:inline-block;font-size:11px;border-radius:6px;padding:1px 6px;margin-right:6px;
  border:1px solid var(--line);color:var(--ink2);vertical-align:1px}
.lg-kind.k-ui{color:var(--blue);border-color:rgba(77,107,254,.28)}
.lg-kind.k-data{color:var(--green);border-color:rgba(34,160,107,.28)}
.lg-kind.k-arch{color:#7A5AF8;border-color:rgba(122,90,248,.28)}
.lg-kind.k-fix{color:var(--yellow);border-color:rgba(216,150,20,.3)}
.lg-kind.k-ops{color:var(--red);border-color:rgba(229,72,77,.3)}
.lg-item{padding:9px 0;border-bottom:1px solid var(--line)}
.lg-item:last-child{border-bottom:0}
.lg-day{font-size:15px;font-weight:var(--fw-strong);margin:16px 0 2px}
.lg-sub{font-size:11.5px;color:var(--ink3);margin:0 0 6px}
.lg-note{font-size:12.5px;color:var(--ink2);margin:4px 0 0;line-height:1.7}
/* 设置分组 */
.set-group{
  font-size:11.5px;color:var(--ink3);letter-spacing:.06em;
  padding:18px 0 2px;font-weight:var(--fw-strong);
}
.set-group:first-child{padding-top:2px}
.sel-wrap{position:relative;flex:1;min-width:0;display:flex}
.ctl-btn{
  flex:1;min-width:0;border:1px solid var(--line);border-radius:11px;background:var(--card);
  color:var(--ink2);font-family:inherit;font-size:11.5px;line-height:1.2;padding:9px 4px;
  text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;
  box-shadow:0 1px 2px rgba(20,22,28,.03);outline:none;
}
.ctl-btn:active{background:var(--soft)}
.ctl-btn.primary{color:var(--blue);border-color:rgba(77,107,254,.26);background:rgba(77,107,254,.06);font-weight:600}
.sel-wrap .ctl-btn{appearance:none;-webkit-appearance:none;padding-right:14px}
.sel-wrap::after{
  content:'⌄';position:absolute;right:5px;top:50%;transform:translateY(-60%);
  font-size:10px;color:var(--ink3);pointer-events:none;
}
.composer{display:flex;align-items:flex-end;gap:8px}
#input{
  flex:1;resize:none;border:1px solid var(--line);background:var(--bg);color:var(--ink);
  border-radius:20px;padding:10px 14px;font-family:inherit;
  /* 必须 >=16px：iOS 对小于 16px 的输入框会自动放大页面 */
  font-size:16px;line-height:1.5;
  max-height:120px;min-height:40px;outline:none;
}
#input:focus{border-color:var(--blue);background:var(--card)}
.send{
  flex:0 0 auto;width:40px;height:40px;border-radius:50%;border:0;cursor:pointer;
  background:var(--blue);color:#fff;font-size:18px;line-height:1;
  display:flex;align-items:center;justify-content:center;
}
.send:disabled{background:#C9D0E3;cursor:default}
/* 抽屉 */
.scrim{
  position:fixed;inset:0;background:rgba(20,22,28,.28);opacity:0;pointer-events:none;
  transition:opacity .2s;z-index:30;
}
.scrim.on{opacity:1;pointer-events:auto}
/* 面板用的遮罩要盖过抽屉（z 65），比对话遮罩更深一点 */
.scrim2{
  position:fixed;inset:0;background:rgba(20,22,28,.32);opacity:0;pointer-events:none;
  transition:opacity .2s;z-index:64;
}
.scrim2.on{opacity:1;pointer-events:auto}
.drawer{
  position:fixed;top:0;right:0;bottom:0;width:86%;max-width:400px;background:var(--card);
  transform:translateX(102%);transition:transform .24s cubic-bezier(.22,.61,.36,1);
  z-index:40;display:flex;flex-direction:column;
  box-shadow:-8px 0 24px rgba(20,22,28,.08);
}
/* 设置抽屉从左侧滑出：贴左、初始左移 100%、阴影翻到右边 */
.drawer.left{
  right:auto;left:0;transform:translateX(-102%);
  box-shadow:8px 0 24px rgba(20,22,28,.08);
}
.drawer.on{transform:translateX(0)}
.drawer-h{
  flex:0 0 auto;height:52px;display:flex;align-items:center;justify-content:space-between;
  padding:0 8px 0 16px;border-bottom:1px solid var(--line);font-weight:600;font-size:15px;
}
.drawer-body{flex:1;overflow-y:auto;padding:12px 16px calc(16px + var(--safe-b))}
/* 双 Tab */
.task-tabs{flex:0 0 auto;display:flex;padding:0 16px;border-bottom:1px solid var(--line)}
.task-tab{
  flex:1;border:0;background:none;font-family:inherit;font-size:14px;
  color:var(--ink3);padding:13px 0;cursor:pointer;position:relative;
}
.task-tab.on{color:var(--ink);font-weight:600}
.task-tab.on::after{
  content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;background:var(--blue);
}
/* 状态色：pending 黄 / processing 蓝 / completed 绿 / failed 红 */
.dot.pending{background:var(--yellow)}
.dot.processing{background:var(--blue)}
.dot.completed{background:var(--green)}
.dot.failed{background:var(--red)}
/* 结果弹窗 */
.modal{
  position:fixed;inset:0;z-index:60;display:none;
  align-items:center;justify-content:center;padding:24px;
  background:rgba(20,22,28,.35);
}
.modal.on{display:flex}
.modal-card{
  width:100%;max-width:440px;max-height:70vh;background:var(--card);
  border-radius:16px;display:flex;flex-direction:column;overflow:hidden;
  box-shadow:0 12px 40px rgba(20,22,28,.18);
}
.modal-h{
  flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;
  padding:0 8px 0 16px;height:48px;border-bottom:1px solid var(--line);
  font-size:14px;font-weight:600;
}
.modal-body{
  flex:1;overflow-y:auto;margin:0;padding:14px 16px;
  font-family:inherit;font-size:13.5px;line-height:1.7;color:var(--ink2);
  white-space:pre-wrap;word-break:break-word;
}
.mh-actions{display:flex;align-items:center;gap:4px}
.modal-foot{display:flex;gap:8px;padding:12px 16px;border-top:1px solid var(--line)}
.modal-foot .btn{flex:1;margin:0}
.btn.ghost{background:var(--soft);color:var(--ink2)}
/* 删除这类动作：浅红底、暗红字，不用刺眼的大红 */
.btn.danger-soft{background:#FCF1F1;color:#A44A4A;border-color:#F1DADA}
.btn.danger-soft:active{background:#F8E7E7}
.field-label{display:block;font-size:12px;color:var(--ink3);margin:12px 0 6px}
.modal-body input[type=text],.modal-body textarea{
  width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;
  padding:10px 12px;font-family:inherit;font-size:16px;background:var(--bg);color:var(--ink);outline:none;
}
.modal-body textarea{resize:vertical;min-height:88px;line-height:1.55}
/* 一页小抄 */
.fact-intro{font-size:12px;color:var(--ink3);line-height:1.65;margin:2px 0 10px}
.fact-intro code{background:var(--soft);border-radius:4px;padding:1px 4px;font-size:11.5px}
.fact-row{padding:11px 0;border-bottom:1px solid var(--line)}
.fact-row:last-child{border-bottom:0}
.fact-value{font-size:14px;color:var(--ink);line-height:1.55;white-space:pre-wrap;word-break:break-word}
.fact-keys{font-size:11.5px;color:var(--ink3);margin-top:3px;word-break:break-all}
.fact-meta{font-size:11px;color:var(--ink3);margin-top:2px}
.fact-actions{display:flex;gap:8px;margin-top:8px}
.fact-actions .mini-btn{flex:1;padding:7px 0}
.mini-btn.danger{color:var(--red);border-color:rgba(229,72,77,.32)}
.toast{position:fixed;left:16px;right:16px;bottom:calc(84px + var(--safe-b));z-index:70;
  background:#1F2430;color:#fff;border-radius:12px;padding:12px 14px;font-size:13px;
  display:flex;align-items:center;gap:10px;box-shadow:0 8px 24px rgba(0,0,0,.2)}
.toast button{margin-left:auto;background:none;border:0;color:#9DB7FF;font-family:inherit;
  font-size:13px;font-weight:600;cursor:pointer}
/* 任务行 */
.task{display:flex;align-items:flex-start;gap:10px;padding:12px 0;border-bottom:1px solid var(--line)}
.task:last-child{border-bottom:0}
.dot{flex:0 0 auto;width:8px;height:8px;border-radius:50%;margin-top:7px;background:var(--ink3)}
.dot.green{background:var(--green)}
.dot.yellow{background:var(--yellow)}
.dot.red{background:var(--red)}
.task .body{flex:1;min-width:0}
.task .tt{font-size:14px;color:var(--ink);word-break:break-word}
.task .tm{font-size:11.5px;color:var(--ink3);margin-top:3px}
.task .del{
  flex:0 0 auto;border:0;background:none;cursor:pointer;font-size:15px;
  color:var(--ink3);padding:2px 4px;border-radius:8px;
}
.task .del:active{background:var(--soft)}
/* 设置 */
.lbl{display:block;font-size:12.5px;color:var(--ink2);margin:6px 0}
#key{
  width:100%;border:1px solid var(--line);border-radius:12px;padding:10px 12px;
  font-family:inherit;font-size:16px;background:var(--bg);color:var(--ink);outline:none;
}
#key:focus{border-color:var(--blue);background:var(--card)}
.btn{
  width:100%;margin-top:12px;border:0;border-radius:12px;background:var(--blue);color:#fff;
  font-family:inherit;font-size:15px;font-weight:600;padding:11px;cursor:pointer;
}
.link{
  width:100%;margin-top:10px;border:0;background:none;color:var(--ink3);
  font-family:inherit;font-size:13px;padding:8px;cursor:pointer;
}
.hint{font-size:12.5px;color:var(--ink3);margin:14px 0 0;text-align:center}
.quiet{font-size:13px;color:var(--ink3);text-align:center;padding:28px 0}
/* 折叠面板（Grok 风格） */
.fold{/* 不画线：靠标题间距分隔即可 */}
.fold-h{
  list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;
  padding:15px 0;font-size:14px;font-weight:600;color:var(--ink);
}
.fold-h::-webkit-details-marker{display:none}
.fold-h::marker{content:""}
.caret{
  width:0;height:0;flex:0 0 auto;
  border-left:5px solid var(--ink3);
  border-top:4px solid transparent;border-bottom:4px solid transparent;
  transition:transform .18s ease;
}
.fold-body{padding:0 0 18px}
/* 额度行：图标 名称 …… 绿点 状态 */
.q-row{
  display:flex;align-items:center;gap:8px;padding:11px 0;
  border-bottom:1px solid var(--line);font-size:14px;
}
.q-row:last-child{border-bottom:0}
.q-icon{
  flex:0 0 auto;width:13px;height:13px;display:flex;align-items:center;justify-content:center;
}
.q-icon svg{width:100%;height:100%;fill:currentColor;display:block}
.q-name{
  flex:1;min-width:0;color:var(--ink);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.q-dot{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:var(--green)}
.q-dot.bad{background:var(--red)}
.q-state{flex:0 0 auto;font-size:14px;color:var(--ink2);white-space:nowrap}
.conn-line{font-size:13px;color:var(--ink3);text-align:center;margin:26px 0 0}
.ver{font-size:13px;color:var(--ink3);text-align:center;margin:4px 0 0}

/* 顶部工具行：角色 / 增补 / 反馈 */
.toolrow{display:flex;align-items:center;gap:8px;padding:0 16px 6px;flex-wrap:wrap}
.mini-sel,.upbtn{
  border:1px solid var(--line);background:var(--card);color:var(--ink2);
  font-family:inherit;font-size:13px;padding:5px 11px;border-radius:999px;outline:none;
}
.upbtn{cursor:pointer}
.upbtn svg{width:14px;height:14px;vertical-align:-2px}
/* 通用列表行 */
.krow{display:flex;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--line);font-size:13.5px}
.krow:last-child{border-bottom:0}
.kmain{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}
.knum{flex:0 0 auto;color:var(--ink3);font-size:12px}
.badge{font-size:11px;color:var(--ink3);border:1px solid var(--line);border-radius:6px;padding:1px 5px;margin-left:6px}
.badge.ai{color:var(--blue)}
/* 确认卡 */
.cc{border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:10px}
.cc-h{font-size:12px;color:var(--ink3);margin-bottom:6px}
.cc-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
.cc-head .cc-h{margin:0}
.cc-skip{border:0;background:none;color:var(--ink3);font-family:inherit;font-size:12px;padding:2px 4px;cursor:pointer}
.cc-src{font-size:11px;color:var(--ink3);margin:6px 0 4px;word-break:break-all}
.cc-quote{background:var(--soft);border-radius:8px;padding:9px 10px;font-size:13px;line-height:1.6;white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto}
.cc-hit{background:rgba(77,107,254,.14);color:var(--ink);border-radius:3px;padding:0 2px;font-weight:600}
.cc-claim{border:0.5px solid #85B7EB;border-radius:8px;padding:9px 10px;font-size:13px;color:var(--blue);margin-top:8px;line-height:1.6}
.cc-hint{font-size:11.5px;color:var(--ink3);margin-top:6px;line-height:1.5}
.cc-btns{display:flex;gap:8px;margin-top:10px}
.cc-btns button{flex:1;font-family:inherit;font-size:13px;padding:8px 4px;border-radius:8px;border:0.5px solid var(--line);background:transparent;color:var(--ink2);cursor:pointer}
.cc-btns .go{border-color:var(--blue);background:var(--blue);color:#fff}
/* 待确认分组（2026-11-06 重设计：同批同来源收成一组） */
.cc-group{border:0.5px solid var(--line);border-radius:12px;margin-bottom:12px;overflow:hidden}
.cc-group-h{background:var(--soft);padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px}
.cc-group-t{font-size:13px;font-weight:var(--fw-strong)}
.cc-group-n{font-size:12px;color:var(--ink3);flex:0 0 auto}
.cc-group-src{font-size:11.5px;color:var(--ink3);padding:0 12px 8px;background:var(--soft);word-break:break-all}
.cc-group-body{padding:10px 12px 2px}
.cc-group-body .cc{border:0;border-radius:0;padding:0;margin:0 0 12px}
.cc-label{font-size:11.5px;color:var(--ink3);margin:8px 0 4px}
.cc-ask{font-size:14px;line-height:1.6}
.cc-wrong{font-size:12px;color:var(--ink2);background:var(--soft);border-radius:8px;padding:8px 10px;line-height:1.5;cursor:pointer}
.cc-wrong.open{white-space:pre-wrap;word-break:break-word;max-height:200px;overflow:auto}
.cc-wrong .cc-more-inline{color:var(--blue)}
.cc-input{width:100%;box-sizing:border-box;border:0.5px solid var(--line);border-radius:8px;padding:9px 11px;font-family:inherit;font-size:14px;background:var(--bg);color:var(--ink);outline:none}
.cc-more{border:0;border-top:0.5px solid var(--line);background:transparent;width:100%;font-family:inherit;font-size:12px;color:var(--ink2);padding:10px;cursor:pointer}
.cc-note{font-size:11.5px;color:var(--ink3);line-height:1.6;margin:10px 0 0}
/* 文档阅读 / 洞察卡 */
.docbody{white-space:pre-wrap;word-break:break-word;font-size:12.5px;line-height:1.75}
.docmeta{font-size:11.5px;color:var(--ink3);line-height:1.7;margin-bottom:8px}
.daily-note{font-size:16.5px;line-height:1.8;color:var(--ink);white-space:pre-wrap;word-break:break-word;padding:4px 0 10px}
.ins-card{border:0.5px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:8px}
.ins-card h4{margin:0 0 6px;font-size:13.5px;font-weight:var(--fw-strong)}
.ins-card pre{margin:0;white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:12.5px;line-height:1.6;color:var(--ink2)}
.subtle{font-size:12px;color:var(--ink3);line-height:1.6;margin:6px 0}
.sw{display:flex;align-items:center;justify-content:space-between;padding:8px 0;font-size:13.5px;border-bottom:1px solid var(--line)}
.sw:last-child{border-bottom:0}
.sw input{width:18px;height:18px;accent-color:var(--blue)}
.fold-body input[type=text],.fold-body textarea{
  width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;padding:9px 11px;
  font-family:inherit;font-size:16px;background:var(--bg);color:var(--ink);outline:none;margin-top:8px;
}
.md-live{white-space:pre-wrap;word-break:break-word;font-size:14px;line-height:1.7}
.tree-row{padding:7px 0;font-size:13.5px;border-bottom:1px solid var(--line);cursor:pointer}
.tree-row:last-child{border-bottom:0}
.chip{border:1px solid var(--line);background:var(--card);color:var(--ink2);font-family:inherit;font-size:12px;padding:5px 10px;border-radius:999px;cursor:pointer}
.chip.on{background:var(--blue);border-color:var(--blue);color:#fff}


/* Markdown 阅读器（零依赖，纯 DOM 构建，不用 innerHTML） */
.md{font-size:14px;line-height:1.85;color:var(--ink)}
.md h1,.md h2,.md h3,.md h4{line-height:1.4;margin:18px 0 8px;font-weight:var(--fw-strong)}
.md h1{font-size:20px} .md h2{font-size:17px} .md h3{font-size:15px} .md h4{font-size:14px}
.md p{margin:8px 0} .md li{margin:4px 0;line-height:1.8}
.md ul,.md ol{padding-left:20px;margin:8px 0}
.md strong{font-weight:var(--fw-strong);color:var(--ink)}
.md code{background:var(--soft);padding:1px 5px;border-radius:4px;font-size:12.5px}
.md pre{background:var(--soft);border-radius:8px;padding:12px;overflow-x:auto;margin:10px 0}
.md pre code{background:none;padding:0}
.md blockquote{border-left:3px solid var(--blue);padding-left:12px;color:var(--ink2);margin:10px 0}
.md table{border-collapse:collapse;width:100%;margin:10px 0;display:block;overflow-x:auto}
.md th,.md td{border:0.5px solid var(--line);padding:6px 9px;font-size:12.5px;text-align:left;white-space:normal;min-width:88px}
.md th{background:var(--soft);font-weight:var(--fw-strong)}
.md hr{border:0;border-top:0.5px solid var(--line);margin:16px 0}
.md a{color:var(--blue)}
.md-tool{display:flex;align-items:center;gap:6px}
.mini-btn{border:0.5px solid var(--line);background:transparent;color:var(--ink2);font-family:inherit;font-size:12px;padding:4px 9px;border-radius:8px;cursor:pointer}
.mini-btn.on{background:var(--blue);border-color:var(--blue);color:#fff}
.ui-row{display:flex;align-items:center;gap:6px;padding:7px 0;border-bottom:1px solid var(--line);font-size:13px}
.ui-row:last-child{border-bottom:0}


/* ================= 高定 UI 规范（10 条） ================= */
:root{
  --fw-strong:500; --fw-body:400;
  --bg:#F6F7F9; --card:#FFFFFF; --raise:#FBFBFC; --float:#FFFFFF;
  --ink:#15171C; --ink2:#5A6172; --ink3:#9AA0AE;
  --line:rgba(20,22,28,.06); --soft:#EFF1F4;
  --spring-sheet:linear(0.0000 0.0%, 0.0733 3.8%, 0.2151 7.7%, 0.3631 11.5%, 0.4947 15.4%, 0.6042 19.2%, 0.6922 23.1%, 0.7616 26.9%, 0.8158 30.8%, 0.8579 34.6%, 0.8905 38.5%, 0.9156 42.3%, 0.9350 46.2%, 0.9500 50.0%, 0.9615 53.8%, 0.9703 57.7%, 0.9772 61.5%, 0.9824 65.4%, 0.9865 69.2%, 0.9896 73.1%, 0.9920 76.9%, 0.9938 80.8%, 0.9952 84.6%, 0.9963 88.5%, 0.9972 92.3%, 0.9978 96.2%, 0.9983 100.0%);
  --spring-tap:linear(0.0000 0.0%, 0.0408 3.8%, 0.1465 7.7%, 0.2932 11.5%, 0.4595 15.4%, 0.6278 19.2%, 0.7843 23.1%, 0.9198 26.9%, 1.0288 30.8%, 1.1092 34.6%, 1.1616 38.5%, 1.1888 42.3%, 1.1946 46.2%, 1.1839 50.0%, 1.1614 53.8%, 1.1318 57.7%, 1.0990 61.5%, 1.0665 65.4%, 1.0366 69.2%, 1.0112 73.1%, 0.9910 76.9%, 0.9764 80.8%, 0.9671 84.6%, 0.9627 88.5%, 0.9622 92.3%, 0.9648 96.2%, 0.9696 100.0%);
}
/* 1) 禁黑框与纯黑：4 层 1-3% 微明度背景 */
body{background:var(--bg)}
.drawer{background:var(--raise)}
.modal-card{background:var(--float)}
/* 2) 输入框聚焦禁描边，改用加深双环 */
#input:focus,#key:focus,.fold-body input:focus,.fold-body textarea:focus{
  outline:none;border-color:transparent;
  box-shadow:0 0 0 1px rgba(77,107,254,.26),0 0 0 4px rgba(77,107,254,.09);
}
/* 5) 图标下移 0.125em 与文字对齐 */
.icon svg,.upbtn svg,.mini-btn svg{transform:translateY(.125em)}
/* 6) 数字锁等宽，防跳动 */
.knum,.q-state,.docmeta,.meta,.ver,.conn-line,.badge,.md td,.tm{font-variant-numeric:tabular-nums}
/* 8) 正文断行更自然 */
.md p,.md li,.bubble,.cc-quote,.cc-claim,.docbody{text-wrap:pretty}
/* 7) 折叠用 Grid 0fr -> 1fr */
.fold-h{
  width:100%;border:0;background:none;font-family:inherit;text-align:left;
  list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;
  padding:15px 0;font-size:14px;font-weight:var(--fw-strong);color:var(--ink);
}
.fold-h::-webkit-details-marker{display:none}
.fold-body{display:grid;grid-template-rows:0fr;transition:grid-template-rows .34s var(--spring-sheet)}
.fold-inner{overflow:hidden;min-height:0}
.fold.open>.fold-body{grid-template-rows:1fr}
.fold.open .caret{transform:rotate(90deg)}
.ext{font-size:13px;color:var(--ink3);line-height:1}
#guideModal .modal-card{max-height:85vh}
/* 9) 弹簧：抽屉零回弹，点击微弹 */
.drawer{transition:transform .34s var(--spring-sheet)}
.cc-btns .go,.send,.mini-btn{transition:transform .4s var(--spring-tap),background .18s ease,color .18s ease}
.cc-btns .go:active,.send:active,.mini-btn:active{transform:scale(.96)}
/* 4) 流式逐字：blur(6px) 渐显 120ms，字间错开 30ms */
.tk{display:inline;animation:tkIn .12s cubic-bezier(.22,.61,.36,1) both}
@keyframes tkIn{from{opacity:0;filter:blur(6px)}to{opacity:1;filter:blur(0)}}
/* 10) 复制按钮 */
.cp{margin-top:8px}
@media (prefers-reduced-motion:reduce){.tk{animation:none}.drawer,.fold-body{transition:none}}
/* 3) 暗色：字重全降 40%（500→300 / 400→300）+ 深底浅字 */
@media (prefers-color-scheme:dark){
  :root{
    --fw-strong:300; --fw-body:300;
    --bg:#0F1115; --card:#161920; --raise:#1A1E26; --float:#1E222B;
    --ink:#E9EBF0; --ink2:#A7AEBC; --ink3:#6F7787;
    --line:rgba(255,255,255,.075); --soft:#232833;
  }
  body{font-weight:300}
  .md th{background:#20252F}
}

</style>
</head>
<body>

<header class="top">
  <button id="btnSettings" class="icon" type="button" aria-label="设置">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9h16M4 15h16"/></svg>
  </button>
  <h1>LifeOS</h1>
  <button id="btnTasks" class="icon" type="button" aria-label="任务队列">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7h11M9 12h11M9 17h11"/><circle cx="4.6" cy="7" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.6" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.6" cy="17" r="1.3" fill="currentColor" stroke="none"/></svg>
  </button>
</header>

<div id="today" class="today" hidden>
  <div class="today-head">
    <span class="tdot" aria-hidden="true"></span>
    <span id="todayText"></span>
    <span id="todayMore" class="td-more" hidden>›</span>
  </div>
  <div id="todayItems" class="today-items"></div>
</div>

<div id="healthNudge" class="today" hidden>
  <span class="tdot" aria-hidden="true"></span>
  <span id="healthNudgeText" style="flex:1">健康数据还没同步</span>
  <button id="healthUploadBtn" class="mini-btn on" type="button">一键上传</button>
  <button id="healthLaterBtn" class="mini-btn" type="button">稍后</button>
</div>

<main id="chat" class="chat">
  <div id="empty" class="empty">
    <p class="t">欢迎回来，你的云端大脑已就绪。</p>
    <button id="emptyGuide" class="link" type="button">第一次用？看怎么用 →</button>
  </div>
</main>

<div class="dock">
  <div class="ctrlrow">
    <button id="btnMode" class="mode-chip" type="button" aria-haspopup="dialog">
      <span class="mc-dot" id="modeDot"></span>
      <span class="mc-name" id="modeModel">免费接口</span>
      <span class="mc-sep">·</span>
      <span id="modeMask">默契老友</span>
      <span class="mc-caret">⌄</span>
    </button>
    <span class="spacer"></span>
    <button id="btnPlus" class="plus-chip" type="button" aria-label="更多操作" aria-haspopup="dialog">＋</button>
    <input id="fileInput" type="file" accept=".md,.txt,.csv,.json,.log" multiple style="display:none">
  </div>
  <div class="composer">
    <textarea id="input" rows="1" maxlength="2000" placeholder="说点什么，或问个问题…" enterkeyhint="send"></textarea>
    <button id="send" class="send" type="button" aria-label="发送">↑</button>
  </div>
</div>

<div id="scrim" class="scrim"></div>

<div id="resModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h"><span id="resTitle">任务详情</span><button id="resClose" class="icon" type="button" aria-label="关闭">✕</button></div>
    <pre id="resBody" class="modal-body"></pre>
  </div>
</div>

<div id="guideModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h">
      <span>使用指南</span>
      <span class="mh-actions">
        <button id="guideLogBtn" class="mini-btn" type="button">升级记录</button>
        <button id="guideClose" class="icon" type="button" aria-label="关闭">✕</button>
      </span>
    </div>
    <div id="guideModalBody" class="modal-body md"></div>
  </div>
</div>

<div id="factsModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h"><span>一页小抄</span><span class="mh-actions"><button id="factAdd" class="mini-btn" type="button">＋ 添加</button><button id="factsClose" class="icon" type="button" aria-label="关闭">✕</button></span></div>
    <div class="modal-body">
      <div class="fact-intro">
        这是你的「核心事实」：回答前先查这里，命中就 <b>0 token 直接答</b>，不调模型、不检索。
        多个问法用 <code>|</code> 分隔，例如 <code>老婆|妻子|配偶</code>。这里不是聊天记录，只放你确认过的硬事实。
      </div>
      <div id="factList"></div>
    </div>
  </div>
</div>

<div id="factModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h"><span id="factModalTitle">添加事实</span><button id="factClose" class="icon" type="button" aria-label="关闭">✕</button></div>
    <div class="modal-body">
      <label class="field-label" for="factKey">问题 / 关键词（多个用 | 分隔）</label>
      <input id="factKey" type="text" placeholder="例如：老婆|妻子|配偶">
      <label class="field-label" for="factVal">答案 / 事实</label>
      <textarea id="factVal" rows="3" placeholder="例如：我妻子叫庄谨瑜。"></textarea>
      <p class="subtle" id="factHint">保存后会立刻用于回答。这里只放你确认过的硬事实，不放聊天记录。</p>
    </div>
    <div class="modal-foot">
      <button id="factCancel" class="btn ghost" type="button">取消</button>
      <button id="factSave" class="btn" type="button">保存</button>
    </div>
  </div>
</div>

<div id="cardModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h"><span id="cardModalTitle">补充上下文</span><button id="cardClose" class="icon" type="button" aria-label="关闭">✕</button></div>
    <div class="modal-body">
      <p class="subtle" id="cardModalHint"></p>
      <textarea id="cardModalText" rows="4" placeholder="补充一句背景，例如：这是 2011 年在花园村中学发生的事。"></textarea>
    </div>
    <div class="modal-foot">
      <button id="cardCancel" class="btn ghost" type="button">取消</button>
      <button id="cardSave" class="btn" type="button">保存并确认</button>
    </div>
  </div>
</div>

<div id="taskChatModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h"><span>任务对话</span><button id="taskChatClose" class="icon" type="button" aria-label="关闭">✕</button></div>
    <div class="modal-body">
      <p class="subtle">描述你要电脑执行的任务。DeepSeek 会先理解并给出方案，再提交到「待完成」悬赏池；电脑端领取执行后回传结果。</p>
      <textarea id="taskChatText" rows="4" placeholder="例如：把 2026 年 1-10 月的支付宝账单按类别汇总，输出一张 Markdown 表。"></textarea>
      <div id="taskChatStatus" class="subtle"></div>
      <div id="taskChatPlan" class="cc-quote" style="display:none;max-height:220px;margin-top:10px"></div>
    </div>
    <div class="modal-foot">
      <button id="taskChatCancel" class="btn ghost" type="button">取消</button>
      <button id="taskChatSubmit" class="btn" type="button">生成方案并提交</button>
    </div>
  </div>
</div>

<div id="logModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h">
      <span>升级记录</span>
      <button id="logClose" class="icon" type="button" aria-label="关闭">✕</button>
    </div>
    <div id="logBody" class="modal-body md"></div>
  </div>
</div>

<div id="docModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h">
      <span id="docTitle">原文</span>
      <span class="md-tool">
        <button id="docMode" class="mini-btn on" type="button">排版</button>
        <button id="docClose" class="icon" type="button" aria-label="关闭">✕</button>
      </span>
    </div>
    <div id="docMeta" class="docmeta" style="padding:0 16px"></div>
    <div id="docRender" class="modal-body md"></div>
    <pre id="docBody" class="modal-body docbody" style="display:none"></pre>
    <div id="docCorrect" style="padding:0 16px 8px"></div>
  </div>
</div>

<div id="sheetScrim" class="scrim2"></div>
<script type="application/json" id="changelogData">__LIFEOS_CHANGELOG__</script>
<div id="modeSheet" class="sheet" aria-hidden="true">
  <div class="sheet-grab"></div>
  <div id="modeSheetBody"></div>
</div>
<div id="plusSheet" class="sheet" aria-hidden="true">
  <div class="sheet-grab"></div>
  <div id="plusSheetBody"></div>
</div>

<aside id="taskDrawer" class="drawer" aria-hidden="true">
  <div class="drawer-h"><span>任务队列</span><button id="taskClose" class="icon" type="button" aria-label="关闭">✕</button></div>
  <div class="task-tabs" role="tablist">
    <button id="tabConfirm" class="task-tab on" type="button" role="tab" aria-selected="true">待确认</button>
    <button id="tabOpen" class="task-tab" type="button" role="tab" aria-selected="false">待完成</button>
    <button id="tabDone" class="task-tab" type="button" role="tab" aria-selected="false">已完成</button>
  </div>
  <div id="taskList" class="drawer-body"><p class="quiet">加载中…</p></div>
</aside>

<aside id="setDrawer" class="drawer left" aria-hidden="true">
  <div class="drawer-h"><span>设置</span><button id="setClose" class="icon" type="button" aria-label="关闭">✕</button></div>
  <div class="drawer-body">
    <div class="set-group">常用</div>
    <div class="fold" id="guideFold">
      <button class="fold-h" type="button" aria-expanded="false" aria-haspopup="dialog"><span>怎么用</span><span class="ext" aria-hidden="true">↗</span></button>
      <div class="fold-body"><div class="fold-inner"><div id="guideBody" class="md"><p class="subtle">加载中…</p></div></div>
      </div>
    </div>

    <div class="fold" id="logFold">
      <button class="fold-h" type="button" aria-expanded="false" aria-haspopup="dialog">
        <span data-latest="__LIFEOS_LOG_DATE__">升级记录<i id="logDot" class="ndot" hidden></i></span>
        <span class="ext" aria-hidden="true">↗</span>
      </button>
      <div class="fold-body"><div class="fold-inner"><p class="subtle">每次改了什么，用大白话按天记在这儿。</p></div>
      </div>
    </div>

    <div class="fold" id="quotaFold">
      <button class="fold-h" type="button" aria-expanded="false">
        <span>模型额度</span>
        <span class="caret" aria-hidden="true"></span>
      </button>
      <div class="fold-body"><div class="fold-inner">
        <div id="quotaList"><p class="quiet">加载中…</p></div>
      </div>
      </div>
    </div>

    <div class="fold" id="freeQuotaFold">
      <button class="fold-h" type="button" aria-expanded="false">
        <span>免费额度表</span>
        <span class="caret" aria-hidden="true"></span>
      </button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle">按刷新时间、每日额度和实测角色排班；只统计经过 LifeOS 的调用。</p>
        <div id="freeQuotaBox"><p class="quiet">加载中…</p></div>
      </div>
      </div>
    </div>

    <div class="fold" id="healthFold">
      <button class="fold-h" type="button" aria-expanded="false">
        <span>健康日报</span>
        <span class="caret" aria-hidden="true"></span>
      </button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle">每天同步昨天 + 昨晚睡眠；只做趋势、相关性和提醒，不做诊断。</p>
        <button id="healthUpload2" class="mini-btn on" type="button">上传昨天数据</button>
        <div id="healthBox"><p class="quiet">加载中…</p></div>
      </div>
      </div>
    </div>

    <div class="fold" id="costFold">
      <button class="fold-h" type="button" aria-expanded="false">
        <span>今日成本</span>
        <span class="caret" aria-hidden="true"></span>
      </button>
      <div class="fold-body"><div class="fold-inner">
        <div id="costBox"><p class="quiet">加载中…</p></div>
      </div>
      </div>
    </div>

    <div class="set-group">档案与数据</div>
    <div class="fold" id="archiveFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>档案库</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <div id="archiveStats" class="subtle">加载中…</div>
        <input id="archiveQ" type="text" placeholder="搜文件名">
        <div id="archiveTree" style="margin-top:8px"></div>
      </div>
      </div>
    </div>

    <div class="fold" id="uploadFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>数据增补</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle">选文件即入库，原文一字不改。大文件会挂成云端任务，后台慢慢处理。</p>
        <input id="upCategory" type="text" placeholder="分类（微信 / 账单 / 回忆录…）" value="回忆录">
        <input id="upOccurred" type="text" placeholder="事发时间（如 2011 年，可留空）">
        <button id="upPick" class="btn" type="button">选择文件并上传</button>
        <div id="upStatus" class="subtle"></div>
      </div>
      </div>
    </div>

    <div class="fold" id="bigFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>后台任务</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner"><div id="bigTasks"></div></div>
      </div>
    </div>

    <div class="set-group">事实与洞察</div>
    <div class="fold" id="factFold">
      <button class="fold-h" type="button" aria-expanded="false" aria-haspopup="dialog"><span>一页小抄</span><span class="ext" aria-hidden="true">↗</span></button>
      <div class="fold-body"><div class="fold-inner"><p class="subtle">打开管理你的核心事实（0 token 直答的来源）。</p></div>
      </div>
    </div>

    <div class="fold" id="insightFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>模型洞察</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <div id="insightKinds" style="display:flex;gap:6px;flex-wrap:wrap"></div>
        <div id="insightList" style="margin-top:10px"></div>
        <button id="insightGen" class="btn" type="button">重新生成全部</button>
        <p class="subtle">全部由统计算出，不调用模型、不消耗额度。</p>
      </div>
      </div>
    </div>

    <div class="fold" id="timelineFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>时间线</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner"><div id="timelineBox"></div></div>
      </div>
    </div>

    <div class="fold" id="exportFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>带走我的数据</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <div id="exportList"></div>
        <p class="subtle">按分类下载 zip，里面是原始 md 文件树。云端数据不删除。</p>
      </div>
      </div>
    </div>

    <div class="set-group">界面与接入</div>
    <div class="fold" id="moduleFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>模块开关</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner"><div id="moduleSwitches"></div></div>
      </div>
    </div>

    <div class="fold" id="uiFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>界面编排</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle">顺序、显示、默认展开都存在云端，改完立刻生效，不用部署、不用电脑。</p>
        <div id="uiPanels"></div>
        <div id="uiStatus" class="subtle"></div>
      </div>
      </div>
    </div>

    <div class="fold" id="keyFold">
      <button class="fold-h" type="button" aria-expanded="false">
        <span>访问密钥</span>
        <span class="caret" aria-hidden="true"></span>
      </button>
      <div class="fold-body"><div class="fold-inner">
        <input id="key" type="password" placeholder="粘贴访问密钥" autocomplete="current-password" autocapitalize="none" spellcheck="false">
        <button id="keySave" class="btn" type="button">保存并连接</button>
        <button id="keyClear" class="link" type="button">清除本机密钥</button>
      </div>
      </div>
    </div>

    <p id="conn" class="conn-line">未连接</p>
    <p id="verLine" class="ver"></p>
  </div>
</aside>

<script>
(function () {
  // 版本自愈：iOS「添加到主屏幕」会忽略 no-store 长期缓存旧快照。
  // 比对构建号，不一致就带参数强制换一次；sessionStorage 防止无限重载。
  var BUILD = '__LIFEOS_BUILD__';
  try {
    if (sessionStorage.getItem('lifeos_heal_try') !== BUILD) {
      sessionStorage.setItem('lifeos_heal_try', BUILD);
      fetch('/m/version', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.build && d.build !== BUILD) {
            location.replace('/m?b=' + encodeURIComponent(d.build));
          }
        })
        .catch(function () {});
    }
  } catch (e) {}
})();

(function () {
  'use strict';

  // 升级记录随页面一起下发：不联网、不鉴权、不占后端额度也能看。
  // 2026-11-05 后端 D1 读额度打满那天，问答全部 503，只有这个板块还能正常打开。
  var CHANGELOG_DATA = null;
  try {
    var clNode = document.getElementById('changelogData');
    if (clNode) CHANGELOG_DATA = JSON.parse(clNode.textContent);
  } catch (e) { CHANGELOG_DATA = null; }

  var KEY_STORE = 'lifeos_key_v1';
  var MODEL_STORE = 'lifeos_model_pref_v1';
  var MASK_STORE = 'lifeos_mask_v1';
  var MOD_STORE = 'lifeos_modules_v1';
  var SESSION_STORE = 'lifeos_session_v1';
  var MASK_MODULE = { intimate: 'intimate', bazi: 'bazi', socratic: 'socratic', analyst: 'socratic' };
  var CHAT_STORE = 'lifeos_chat_v1';
  var chatHistory = [];
  try { chatHistory = JSON.parse(localStorage.getItem(CHAT_STORE) || '[]') || []; } catch (e) { chatHistory = []; }
  if (!Array.isArray(chatHistory)) chatHistory = [];

  var $ = function (id) { return document.getElementById(id); };
  var chat = $('chat'), empty = $('empty'), input = $('input'), sendBtn = $('send');
  var taskList = $('taskList'), scrim = $('scrim');
  var taskDrawer = $('taskDrawer'), setDrawer = $('setDrawer');

  var activeKey = '';
  var modelPref = 'auto';
  var maskPref = 'default';
  var busy = false;
  // 跨设备会话号：本机第一次打开时生成，之后换手机 / 电脑都用它把聊天拉回来。
  var sessionId = '';

  try { activeKey = localStorage.getItem(KEY_STORE) || ''; } catch (e) {}
  try { modelPref = localStorage.getItem(MODEL_STORE) || 'auto'; } catch (e) {}
  try { maskPref = localStorage.getItem(MASK_STORE) || 'default'; } catch (e) {}
  try { sessionId = localStorage.getItem(SESSION_STORE) || ''; } catch (e) {}
  if (!sessionId) {
    sessionId = 'S' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try { localStorage.setItem(SESSION_STORE, sessionId); } catch (e) {}
  }

  // ---------- 工具 ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function setConn(text) { $('conn').textContent = text; }

  // ---------- 时间：库里存 UTC，一律换算成北京时间给他看 ----------
  // 之前直接把 D1 的 datetime('now') 显示出来，那是 UTC，比他当地晚 8 小时：
  // 下午记的东西会显示成凌晨，看时间线的人只会以为自己记错了。
  function utcMs(v) {
    var m = String(v || '').match(/^([0-9]{4})-([0-9]{2})-([0-9]{2})[T ]([0-9]{2}):([0-9]{2})(?::([0-9]{2}))?/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    var t = Date.parse(String(v || ''));
    return isNaN(t) ? null : t;
  }
  function bjDot(v) {
    return bjText(v, true).replace(/^(\d{4})-(\d{2})-(\d{2})/, '$1.$2.$3');
  }
  function bjText(v, full) {
    var ms = utcMs(v);
    if (ms === null) return String(v || '');
    var d = new Date(ms + 480 * 60000);            // UTC+8 = 北京
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    var now = new Date(Date.now() + 480 * 60000);
    var hm = p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
    if (!full) {
      if (d.getUTCFullYear() === now.getUTCFullYear() && d.getUTCMonth() === now.getUTCMonth() &&
        d.getUTCDate() === now.getUTCDate()) return '今天 ' + hm;
      var yes = new Date(now.getTime() - 86400000);
      if (d.getUTCFullYear() === yes.getUTCFullYear() && d.getUTCMonth() === yes.getUTCMonth() &&
        d.getUTCDate() === yes.getUTCDate()) return '昨天 ' + hm;
    }
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + hm;
  }

  // 对话记录只存在本机：退出/重进还能看到上次的问与答（像 DeepSeek 客户端）。
  // 只存用户与 LifeOS 的消息，不存「已存入起居注」这类系统提示。
  function saveChat() {
    try {
      var tail = chatHistory.slice(-80).map(function (m) {
        return { r: m.r, t: String(m.t || '').slice(0, 8000), meta: String(m.meta || '').slice(0, 200),
          und: String(m.und || '').slice(0, 120), uq: String(m.uq || '').slice(0, 300),
          k: m.k || ('l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
          cites: (m.cites || []).slice(0, 3) };
      });
      localStorage.setItem(CHAT_STORE, JSON.stringify(tail));
    } catch (e) {}
  }
  function remember(m) { chatHistory.push(m); saveChat(); }

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'authorization': 'Bearer ' + activeKey };
    if (opts.body) headers['content-type'] = 'application/json';
    return fetch(path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = {};
        try { d = JSON.parse(t); } catch (e) { d = { error: 'bad_response' }; }
        if (r.status === 401) {
          setConn('密钥无效，请在设置里重新输入');
          openDrawer(setDrawer);
          throw new Error('unauthorized');
        }
        if (!r.ok) {
          // 后端给了中文说明就用人话，别把 backend_quota 这种错误码直接甩给他。
          // 实测 2026-11-05：D1 额度打满时报「密钥无效」会让人白重填一遍密钥。
          throw new Error(d.message || d.error || ('HTTP ' + r.status));
        }
        return d;
      });
    });
  }

  // ---------- 抽屉 ----------
  function openDrawer(d) {
    d.classList.add('on');
    d.setAttribute('aria-hidden', 'false');
    scrim.classList.add('on');
  }
  function closeDrawers() {
    [taskDrawer, setDrawer].forEach(function (d) {
      d.classList.remove('on');
      d.setAttribute('aria-hidden', 'true');
    });
    scrim.classList.remove('on');
    closeSheets();
  }
  scrim.addEventListener('click', closeDrawers);
  $('taskClose').addEventListener('click', closeDrawers);
  $('setClose').addEventListener('click', closeDrawers);

  // ---------- AI 模式：一枚胶囊开一个面板（模型 + 角色两节） ----------
  // Owner 2026-11-05：五枚等权按钮「抓不住主要矛盾」。
  // 现在的层级是：输入框（主）→ 模式胶囊（唯一的设置入口）→ ＋（低频动作）。
  var MODELS = [
    { v: 'auto', name: '免费接口', sub: '不花钱，优先用它', free: true },
    { v: 'radeon-deepseek', name: 'Radeon DeepSeek-V4', sub: '免费 · 档案问答', free: true },
    { v: 'radeon-qwen', name: 'Radeon Qwen3.8', sub: '免费 · 通用/代码', free: true },
    { v: 'glm-5.3-flash', name: 'GLM-5.3-Flash', sub: '付费 · 主力', free: false },
    { v: 'glm-5.3-flashx', name: 'GLM-5.3-FlashX', sub: '付费 · 备用', free: false },
    { v: 'deepseek', name: 'DeepSeek', sub: '付费 · 长文与方案', free: false }
  ];
  var MASKS_UI = [
    { v: 'default', name: '默契老友', sub: '说话直接，不客套' },
    { v: 'analyst', name: '理智分析师', sub: '讲证据、讲逻辑' },
    { v: 'coach', name: '心理教练', sub: '先接住情绪，再讲办法' },
    { v: 'intimate', name: '私密教练', sub: '需要打开「私密」模块' },
    { v: 'bazi', name: '八字命理师', sub: '需要打开「命理」模块' },
    { v: 'clone', name: '我的口吻', sub: '照你说话的样子回' }
  ];
  var MODEL_VALUES = MODELS.map(function (m) { return m.v; });
  if (MODEL_VALUES.indexOf(modelPref) < 0) modelPref = 'auto';

  function findModel(v) {
    for (var i = 0; i < MODELS.length; i++) if (MODELS[i].v === v) return MODELS[i];
    return MODELS[0];
  }
  function findMask(v) {
    for (var i = 0; i < MASKS_UI.length; i++) if (MASKS_UI[i].v === v) return MASKS_UI[i];
    return MASKS_UI[0];
  }
  function renderModeChip() {
    var m = findModel(modelPref), k = findMask(maskPref);
    $('modeModel').textContent = m.name;
    $('modeMask').textContent = k.name;
    $('modeDot').className = 'mc-dot' + (m.free ? '' : ' paid');
  }

  // ---------- 底部面板（AI 模式 / ＋ 共用一套开合） ----------
  var sheetScrim = $('sheetScrim');
  var openSheet = null;
  function closeSheets() {
    if (openSheet) { openSheet.classList.remove('on'); openSheet.setAttribute('aria-hidden', 'true'); }
    openSheet = null;
    sheetScrim.classList.remove('on');
  }
  function showSheet(node) {
    closeSheets();
    openSheet = node;
    node.classList.add('on');
    node.setAttribute('aria-hidden', 'false');
    sheetScrim.classList.add('on');
  }
  sheetScrim.addEventListener('click', closeSheets);

  function sheetRow(title, sub, onPick, checked) {
    var b = el('button', 'sheet-row' + (checked ? ' on' : ''), '');
    b.type = 'button';
    var left = el('div');
    left.appendChild(el('div', '', title));
    if (sub) left.appendChild(el('div', 'sr-sub', sub));
    b.appendChild(left);
    if (checked) b.appendChild(el('span', 'sr-check', '✓'));
    b.addEventListener('click', function () { closeSheets(); onPick(); });
    return b;
  }

  function openModeSheet() {
    var body = $('modeSheetBody');
    body.textContent = '';
    body.appendChild(el('div', 'sheet-h', '用哪个模型'));
    MODELS.forEach(function (m) {
      body.appendChild(sheetRow(m.name, m.sub, function () {
        modelPref = m.v;
        try { localStorage.setItem(MODEL_STORE, modelPref); } catch (e) {}
        renderModeChip();
      }, m.v === modelPref));
    });
    body.appendChild(el('div', 'sheet-h', '用哪种口气'));
    MASKS_UI.forEach(function (k) {
      body.appendChild(sheetRow(k.name, k.sub, function () {
        maskPref = k.v;
        try { localStorage.setItem(MASK_STORE, maskPref); } catch (e) {}
        renderModeChip();
        var need = MASK_MODULE[maskPref];
        var mods = {};
        try { mods = JSON.parse(localStorage.getItem(MOD_STORE) || '{}') || {}; } catch (e) {}
        if (need && !mods[need]) setConn('角色：' + k.name + '（要在「模块开关」里打开才生效）');
      }, k.v === maskPref));
    });
    showSheet($('modeSheet'));
  }
  $('btnMode').addEventListener('click', openModeSheet);
  renderModeChip();

  // ---------- 「＋」面板：低频动作收在这儿，不占主界面 ----------
  function openPlusSheet() {
    var body = $('plusSheetBody');
    body.textContent = '';
    body.appendChild(sheetRow('增补文件', '选文件即入库，原文一字不改', function () {
      $('fileInput').click();
    }));
    body.appendChild(sheetRow('任务对话', '描述要电脑做的活儿，先出方案进「待完成」', function () {
      openTaskChat();
    }));
    body.appendChild(sheetRow('上一条不对', '放进「待确认」，不用解释前因后果', function () {
      markWrong();
    }));
    body.appendChild(sheetRow('一页小抄', '改一条核心事实，回答立刻跟着变', function () {
      openFactsModal();
    }));
    body.appendChild(sheetRow('任务队列', '待确认 / 待完成 / 已完成', function () {
      openDrawer(taskDrawer); loadTasks();
    }));
    showSheet($('plusSheet'));
  }
  $('btnPlus').addEventListener('click', openPlusSheet);

  // ---------- 消息渲染 ----------
  function hideEmpty() {
    if (empty && empty.parentNode) empty.parentNode.removeChild(empty);
    empty = null;
  }

  function addUser(text, noSave) {
    hideEmpty();
    var row = el('div', 'msg user');
    row.appendChild(el('div', 'bubble', text));
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
    if (!noSave) remember({ r: 'u', t: String(text || '') });
  }

  // 理解条：每条回答上面先说「我把它当成什么」，判错了当场点回来。
  // 参照 ChatGPT / Claude 的意图回显，加上「一处可点 = 一次纠正」的最小闭环。
  var INTENT_RETRY = { query: '查档案', record: '记一笔', ask: '聊观点', task: '派任务' };
  function addAi(text, sources, meta, noSave, info) {
    hideEmpty();
    var row = el('div', 'msg ai');
    var b = el('div', 'bubble');
    b.appendChild(el('span', 'label', 'LifeOS'));
    info = info || {};

    if (info.understanding) {
      var und = el('div', 'und');
      var tag = el('span', 'und-tag', '我理解成：' + info.understanding);
      tag.title = '判错了？点这里换成别的做法';
      var lastQ = info.question || '';
      tag.addEventListener('click', function () {
        Array.prototype.forEach.call(und.querySelectorAll('.und-tag'), function (x) {
          x.className = 'und-tag';
        });
        tag.className = 'und-tag on';
        ['query', 'ask', 'record', 'task'].forEach(function (iv) {
          if (und.querySelector('[data-i=' + iv + ']')) return;
          var t2 = el('span', 'und-tag', '改成' + INTENT_RETRY[iv]);
          t2.setAttribute('data-i', iv);
          t2.addEventListener('click', function () {
            if (!lastQ) { setConn('这句太久了，重新问一次就能改判。'); return; }
            handleSend(lastQ, { forceIntent: iv });
          });
          und.appendChild(t2);
        });
      });
      und.appendChild(tag);
      b.appendChild(und);
    }

    var body = el('div');
    var rawText = String(text || '');
    // 先给结论，细节折起来：只在有 --- 分隔时拆，普通回答原样显示
    // 用逐行找 --- 代替正则：正则字面量跨行会把整段脚本写坏（今天真发生了）
    // 换行一律用 NL 变量：正则/转义字面量在这个文件里已经坑过两次
    var NL = String.fromCharCode(10);
    var ls = rawText.split(NL);
    var sepAt = -1;
    for (var li = 0; li < ls.length; li++) { if (ls[li].trim() === '---') { sepAt = li; break; } }
    if (sepAt > 0 && ls.slice(sepAt + 1).join('').trim()) {
      body.textContent = ls.slice(0, sepAt).join(NL);
      var det = document.createElement('details');
      det.className = 'detail-more';
      var sum = document.createElement('summary');
      sum.textContent = '细节与出处';
      var inner = el('div', 'detail-body', ls.slice(sepAt + 1).join(NL).trim());
      det.appendChild(sum); det.appendChild(inner); body.appendChild(det);
    } else if (rawText.length > 260) {
      // 模型不一定听话地写 ---：长答案按前三句切开，先给结论，其余折起来
      var cut = -1, seen = 0;
      for (var ci = 0; ci < rawText.length && seen < 3; ci++) {
        if ('。！？'.indexOf(rawText[ci]) >= 0) { seen++; cut = ci + 1; }
      }
      if (cut < 60 || cut > 420) cut = Math.min(200, rawText.length);
      body.textContent = rawText.slice(0, cut);
      var det2 = document.createElement('details');
      det2.className = 'detail-more';
      var sum2 = document.createElement('summary');
      sum2.textContent = '细节与出处';
      var inner2 = el('div', 'detail-body', rawText.slice(cut).trim());
      det2.appendChild(sum2); det2.appendChild(inner2); body.appendChild(det2);
    } else { body.textContent = rawText; }
    b.appendChild(body);

    // 出处只留一行；其余收进“更多出处”，不把回答下面堆成三行。
    if (info.cites && info.cites.length) {
      var citeLine = function (c) {
        var line = el('div', 'cite', '出处：' + (c.title || '未命名资料') +
          (c.where ? ' · ' + c.where : ''));
        if (c.doc_id) line.addEventListener('click', function () { openDoc(c.doc_id, c.title); });
        return line;
      };
      b.appendChild(citeLine(info.cites[0]));
      if (info.cites.length > 1) {
        var cdet = document.createElement('details');
        cdet.className = 'detail-more';
        var csum = document.createElement('summary');
        csum.textContent = '更多出处（' + (info.cites.length - 1) + '）';
        var cinner = el('div', 'detail-body');
        info.cites.slice(1, 3).forEach(function (c) { cinner.appendChild(citeLine(c)); });
        cdet.appendChild(csum); cdet.appendChild(cinner);
        b.appendChild(cdet);
      }
    }
    // 任务方案：默认折起来，想看再点开，别把对话流撑爆。
    if (info.plan) {
      var det = document.createElement('details');
      var sum = el('summary', 'cite', '查看任务方案（' + (info.task_id ? '#' + info.task_id : '') + '）');
      var pre = el('div', 'cc-quote', info.plan);
      det.appendChild(sum); det.appendChild(pre);
      b.appendChild(det);
    }
    if (meta) b.appendChild(el('div', 'meta', meta));

    var cp = el('button', 'mini-btn cp', '复制');
    cp.type = 'button';
    cp.onclick = function () {
      var raw = text || '';
      var done = function () {
        cp.textContent = '✓ 已复制';
        cp.classList.add('on');
        setTimeout(function () { cp.textContent = '复制'; cp.classList.remove('on'); }, 2500);
      };
      var fb = function () {
        var ta = document.createElement('textarea');
        ta.value = raw; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        ta.remove(); done();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(raw).then(done).catch(fb);
      } else fb();
    };
    b.appendChild(cp);
    // 收起了「＋」面板，但纠错入口不能丢：每条回答下面留一个很小的「不对」。
    var wr = el('button', 'mini-btn', '不对');
    wr.type = 'button';
    wr.onclick = function () { markWrong(info.question || '', text || ''); };
    b.appendChild(wr);
    row.appendChild(b);
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
    if (!noSave) remember({ r: 'a', t: String(text || ''), meta: meta || '',
      und: info.understanding || '', uq: info.question || '',
      cites: (info.cites || []).slice(0, 3) });
  }

  function addNote(text) {
    hideEmpty();
    var row = el('div', 'msg ai');
    var b = el('div', 'bubble');
    b.appendChild(el('span', 'label', 'LifeOS'));
    var body = el('div');
    body.textContent = text;
    b.appendChild(body);
    row.appendChild(b);
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
  }

  // 记录成功后的两个小动作：查看原文 / 记住这条事实。不新增卡片页。
  function addRecordNote(text, docId, raw) {
    hideEmpty();
    var row = el('div', 'msg ai');
    var b = el('div', 'bubble');
    b.appendChild(el('span', 'label', 'LifeOS'));
    b.appendChild(el('div', '', text));
    if (docId) {
      var acts = el('div', 'cc-btns');
      var view = el('button', 'mini-btn', '查看');
      view.type = 'button';
      view.onclick = function () { openDoc(docId); };
      var fact = el('button', 'mini-btn', '记住这条事实');
      fact.type = 'button';
      fact.onclick = function () {
        fact.disabled = true;
        post('facts/from-record', { doc_id: docId, text: raw || text })
          .then(function (d) {
            fact.textContent = d && d.duplicate ? '已记住过' : '已记住';
          })
          .catch(function () { fact.disabled = false; fact.textContent = '记住这条事实'; });
      };
      acts.appendChild(view);
      acts.appendChild(fact);
      b.appendChild(acts);
    }
    row.appendChild(b);
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
  }

  // ---------- 等待动画 ----------
  var typingEl = null;

  function showTyping() {
    hideTyping();
    var row = el('div', 'msg ai');
    var b = el('div', 'bubble');
    b.appendChild(el('span', 'label', 'LifeOS'));
    var dots = el('div', 'typing');
    dots.appendChild(el('i'));
    dots.appendChild(el('i'));
    dots.appendChild(el('i'));
    b.appendChild(dots);
    row.appendChild(b);
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
    typingEl = row;
  }

  function hideTyping() {
    if (typingEl && typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
    typingEl = null;
  }

  // ---------- 发送 ----------
  function setBusy(on) {
    busy = !!on;
    sendBtn.disabled = !!on;
  }

  // 发送：textOverride 用来支持「改判后重发同一句」。
  // operation_id 每次新生成：同一句话被用户手动重发算同一次意图，
  // 但网络重试要用同一个键才幂等——所以键挂在最后一次待发送的消息上。
  var pendingOp = '';
  function handleSend(textOverride, opts) {
    if (busy) return;
    opts = opts || {};
    var text = typeof textOverride === 'string' && textOverride ? textOverride : (input.value || '').trim();
    if (!text) return;
    if (!activeKey) { openDrawer(setDrawer); setConn('请先输入访问密钥'); return; }

    if (typeof textOverride !== 'string') {
      input.value = '';
      input.style.height = 'auto';
      addUser(text);
      pendingOp = 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    var op = pendingOp;
    setBusy(true);
    showTyping();

    streamOrApi('/m/api/ai-chat/stream', {
      method: 'POST',
      body: JSON.stringify({
        content: text, model_preference: modelPref, mask: maskPref,
        session_id: sessionId, operation_id: op, force_intent: opts.forceIntent || ''
      })
    }).then(function (d) {
      setBusy(false);
      hideTyping();
      if (d.type === 'record') {
        if (d.doc_id) addRecordNote(d.msg || '已记住；明天可以直接问回来。', d.doc_id, text);
        else addNote(d.msg || '已存入云端起居注。');
        loadToday();
        pushSession();
        return;
      }
      var meta = '';
      if (d.model_label) {
        var isFree = /免费/.test(d.model_label);
        var label = String(d.model_label).replace(/（免费）|\(免费\)/g, '').trim();
        meta = label + (d.elapsed_ms ? ' · ' + (d.elapsed_ms / 1000).toFixed(1) + 's' : '');
        meta += isFree ? ' · 免费' : (' · 付费' + (d.cost_cny ? ' 约¥' + Number(d.cost_cny).toFixed(3) : ''));
        if (d.degraded) meta += ' · 已降级';
        if (d.escalated) meta += ' · 已换更强模型重答';
        // 证据来自哪一层要说出来：正常只搜提纯层，只有它不够才把逐条聊天/账单逐笔带上。
        if (d.retrieval_tier === 'curated+stream') meta += ' · 提纯层不够，已含原始聊天';
        if (d.retrieval_tier === 'deck') meta += ' · 出处来自索引';
      }
      var info = { understanding: d.understanding, question: text,
        cites: (d.chunk_refs && d.chunk_refs.length ? d.chunk_refs : d.sources) || [],
        plan: d.plan || '', task_id: d.task_id || 0 };
      addAi(d.answer || '（没有生成内容）', d.sources, meta, false, info);
      pushSession();
    }).catch(function (e) {
      setBusy(false);
      hideTyping();
      addNote('发送失败：' + ((e && e.message) || '未知错误'));
    });
  }

  sendBtn.addEventListener('click', function () { handleSend(); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSend();
    }
  });
  input.addEventListener('input', function () {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 120) + 'px';
  });

  // ---------- 任务抽屉 ----------
  // ---------- 知识层：统一走 /m/api/kit/* ----------
  function kit(path, opts) { return api('/m/api/kit/' + path, opts); }
  // 首页唯一主动回报：今天/昨天记了几条；没有记录就说上次多久前。
  var todayDocId = '';
  function loadToday() {
    if (!activeKey) return;
    kit('today').then(function (d) {
      var bar = $('today'), txt = $('todayText'), more = $('todayMore'), box = $('todayItems');
      if (!d || !d.line) { bar.hidden = true; return; }
      txt.textContent = d.line;
      box.textContent = '';
      var items = d.items || [];
      items.forEach(function (it) {
        var row = el('div', 'ti');
        row.onclick = function (e) { e.stopPropagation(); if (it.doc_id) openDoc(it.doc_id); };
        row.appendChild(el('span', 'tt', it.time || ''));
        row.appendChild(el('span', 'tx', it.title || ''));
        box.appendChild(row);
      });
      todayDocId = (d.latest && d.latest.doc_id) || (items[0] && items[0].doc_id) || '';
      if (todayDocId) bar.setAttribute('data-doc', '1'); else bar.removeAttribute('data-doc');
      more.hidden = true;
      bar.hidden = false;
      // 首页已经有一行“今天”，就不再重复欢迎语/引导卡。
      var em = document.getElementById('empty');
      if (em && !chatHistory.length) em.style.display = 'none';
    }).catch(function () {});
  }
  $('today').addEventListener('click', function () {
    if (todayDocId) openDoc(todayDocId);
  });
  function post(path, data) { return kit(path, { method: 'POST', body: JSON.stringify(data || {}) }); }
  function num(n) { return (Number(n) / 10000).toFixed(1) + ' 万字'; }
  function inp(placeholder, type) {
    var i = document.createElement('input');
    i.type = type || 'text'; i.placeholder = placeholder;
    return i;
  }

  // ---------- 任务抽屉：三页签 ----------
  var allTasks = [], allCards = [], taskTab = 'confirm';

  function taskPayload(t) {
    try {
      var p = typeof t.payload === 'string' ? JSON.parse(t.payload) : t.payload;
      return p || {};
    } catch (e) { return {}; }
  }

  function openResultModal(t) {
    $('resTitle').textContent = '#' + t.id + ' ' + (t.title || '');
    var p = taskPayload(t);
    var parts = [];
    if (t.description) parts.push('任务说明：\n' + t.description);
    if (p.plan) parts.push('DeepSeek 方案：\n' + p.plan);
    if (t.result) parts.push('执行结果：\n' + t.result);
    if (!parts.length) parts.push('（这条任务还没有内容）');
    var r = parts.join('\n\n────────\n\n');
    $('resBody').textContent = r.length > 3000 ? (r.slice(0, 3000) + '\n\n…（仅预览前 3000 字）') : r;
    $('resModal').classList.add('on');
  }
  function closeResultModal() {
    $('resModal').classList.remove('on');
    $('resModal').setAttribute('aria-hidden', 'true');
  }

  function taskCard(t) {
    var row = el('div', 'task');
    row.appendChild(el('span', 'dot ' + (t.status || '')));
    var body = el('div', 'body');
    body.appendChild(el('div', 'tt', '#' + t.id + '　' + (t.title || '(无标题)')));
    var sub = t.claimed_by ? ('领取人 ' + t.claimed_by) : '未领取';
    if (t.created_at) sub += ' · ' + bjText(t.created_at);
    body.appendChild(el('div', 'tm', sub));
    row.appendChild(body);
    var del = el('button', 'del', '🗑️');
    del.type = 'button'; del.title = '删除任务';
    del.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (!window.confirm('删除任务 #' + t.id + '？')) return;
      del.disabled = true;
      api('/m/api/tasks/delete', { method: 'POST', body: JSON.stringify({ task_id: t.id }) })
        .then(function () {
          allTasks = allTasks.filter(function (x) { return x.id !== t.id; });
          renderTasks();
        })
        .catch(function (e) { del.disabled = false; window.alert('删除失败：' + (e && e.message)); });
    });
    row.appendChild(del);
    // 待完成看 DeepSeek 方案，已完成看执行结果
    if (taskTab === 'done' || taskTab === 'open') {
      row.addEventListener('click', function () { openResultModal(t); });
    }
    return row;
  }

  // ---------- 任务对话：DeepSeek 出方案 → 写入悬赏池 ----------
  var taskChatCreatedId = 0;
  var taskChatBusy = false;
  function openTaskChat() {
    taskChatCreatedId = 0; taskChatBusy = false;
    $('taskChatText').value = '';
    $('taskChatStatus').textContent = '';
    $('taskChatPlan').style.display = 'none';
    $('taskChatPlan').textContent = '';
    var btn = $('taskChatSubmit');
    btn.textContent = '生成方案并提交';
    btn.disabled = false;
    $('taskChatModal').classList.add('on');
    $('taskChatModal').setAttribute('aria-hidden', 'false');
    setTimeout(function () { $('taskChatText').focus(); }, 50);
  }
  function closeTaskChat() {
    $('taskChatModal').classList.remove('on');
    $('taskChatModal').setAttribute('aria-hidden', 'true');
  }
  $('taskChatClose').addEventListener('click', closeTaskChat);
  $('taskChatCancel').addEventListener('click', closeTaskChat);
  $('taskChatModal').addEventListener('click', function (e) { if (e.target === this) closeTaskChat(); });
  $('taskChatSubmit').addEventListener('click', function () {
    if (taskChatCreatedId) {
      closeTaskChat();
      openDrawer(taskDrawer);
      setTaskTab('open');
      loadTasks();
      return;
    }
    if (taskChatBusy) return;
    var text = ($('taskChatText').value || '').trim();
    if (!text) { window.alert('先描述一下要让电脑做什么。'); return; }
    taskChatBusy = true;
    var btn = $('taskChatSubmit');
    btn.disabled = true;
    btn.textContent = 'DeepSeek 正在理解…';
    $('taskChatStatus').textContent = '正在生成任务方案，请稍等…';
    $('taskChatPlan').style.display = 'none';
    api('/m/api/tasks/plan', { method: 'POST', body: JSON.stringify({ content: text }) })
      .then(function (d) {
        taskChatBusy = false;
        btn.disabled = false;
        taskChatCreatedId = d && d.task ? d.task.id : 0;
        var plan = (d && d.plan) || '';
        $('taskChatPlan').textContent = plan;
        $('taskChatPlan').style.display = plan ? '' : 'none';
        $('taskChatStatus').textContent = '已提交到「待完成」#' + taskChatCreatedId + '，电脑端会领取执行。';
        btn.textContent = '去待完成查看';
      })
      .catch(function (e) {
        taskChatBusy = false;
        btn.disabled = false;
        btn.textContent = '生成方案并提交';
        $('taskChatStatus').textContent = '提交失败：' + ((e && e.message) || '未知错误');
      });
  });

  function decideCard(id, action, edit, supplement) {
    post('cards', {
      id: id, action: action,
      edit: edit || '', supplement: supplement || ''
    }).then(function () {
      allCards = allCards.filter(function (c) { return c.id !== id; });
      renderTasks();
    }).catch(function (e) { window.alert('操作失败：' + (e && e.message)); });
  }

  function cardKindLabel(kind) {
    if (kind === 'fact_slice') return '我的原话切片';
    if (kind === 'date_ambiguity') return '日期有歧义';
    if (kind === 'user_report') return '你标记了不对';
    if (kind === 'ui_change') return '界面改动';
    return '待确认';
  }

  // 原文里高亮 AI 挑出的那句，解决「哪句是哪句」。
  function renderQuote(box, text, claim) {
    box.textContent = '';
    var s = String(text || '');
    var c = String(claim || '').trim();
    var idx = c && c.length >= 2 ? s.indexOf(c) : -1;
    if (idx < 0) { box.textContent = s || '（无）'; return; }
    if (idx > 0) box.appendChild(document.createTextNode(s.slice(0, idx)));
    box.appendChild(el('mark', 'cc-hit', c));
    if (idx + c.length < s.length) box.appendChild(document.createTextNode(s.slice(idx + c.length)));
  }

  var cardModalCard = null, cardModalMode = 'supplement';
  function closeCardModal() {
    $('cardModal').classList.remove('on');
    $('cardModal').setAttribute('aria-hidden', 'true');
  }
  function openCardModal(c, mode) {
    cardModalCard = c; cardModalMode = mode;
    $('cardModalTitle').textContent = mode === 'supplement' ? '补充上下文' : '修改这句';
    $('cardModalHint').textContent = mode === 'supplement'
      ? '补充一句背景，会和原文一起写入结构化索引；保存即确认。'
      : '把 AI 想记成的那句改成你的说法；保存即确认。';
    $('cardModalText').value = mode === 'edit' ? (c.ai_claim || '') : '';
    $('cardModal').classList.add('on');
    $('cardModal').setAttribute('aria-hidden', 'false');
    setTimeout(function () { $('cardModalText').focus(); }, 50);
  }
  $('cardClose').addEventListener('click', closeCardModal);
  $('cardCancel').addEventListener('click', closeCardModal);
  $('cardModal').addEventListener('click', function (e) { if (e.target === this) closeCardModal(); });
  $('cardSave').addEventListener('click', function () {
    var v = $('cardModalText').value.trim();
    if (!v) {
      window.alert(cardModalMode === 'supplement' ? '请补充一句上下文。' : '请填写修改后的内容。');
      return;
    }
    var c = cardModalCard, mode = cardModalMode;
    closeCardModal();
    if (mode === 'supplement') decideCard(c.id, 'supplement', '', v);
    else decideCard(c.id, 'edit', v, '');
  });

  // ---------- 待确认：按「同一次、同一份材料」收成组（2026-11-06 重设计） ----------
  // 两类卡性质不同：user_report 是纠错（填正确说法），fact_slice 是挑一句自己的原话。
  // 旧版把两类混成一种卡片、还让「确认」给那条答错的回答盖章，方向是反的。
  /* CARD_GROUP_SRC_BEGIN */
  // 必须放在这个（主）IIFE 里。<script> 开头还有一段版本自愈 IIFE，
  // 放到那边会在 48 行就闭合，renderCards 看不见这两个函数，整屏卡片渲染中断。
  // 这两个标记之间的源码由单元测试原样取出执行。
  function cardGroupLabel(kind) {
    if (kind === 'user_report') return '我标记了不对';
    if (kind === 'fact_slice') return '我的原话';
    if (kind === 'date_ambiguity') return '日期有歧义';
    if (kind === 'ui_change') return '界面改动';
    return '待确认';
  }
  function groupConfirmCards(cards) {
    var groups = [];
    var byKey = Object.create(null);
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i] || {};
      var kind = String(c.kind || 'other');
      var src = String(c.doc_path || '').split(/[\\/]/).pop().replace(/\.md$/, '');
      var day = String(c.created_at || '').slice(0, 10);
      var key = kind + '|' + src + '|' + day;
      if (!byKey[key]) {
        byKey[key] = { key: key, label: cardGroupLabel(kind), kind: kind, src: src, day: day, cards: [] };
        groups.push(byKey[key]);
      }
      byKey[key].cards.push(c);
    }
    return groups;
  }
  /* CARD_GROUP_SRC_END */
  var expandedGroups = {}, deferredIds = {}, draftAnswers = {}, wrongOpen = {};

  function stripUiNoise(t) {
    // 上报时取整条气泡的 textContent，末尾会带上「复制」按钮文字。
    // 只在显示层裁掉，不改上报内容——否则历史卡与新卡的去重键会对不上。
    var v = String(t || '').trim();
    while (v.slice(-2) === '复制') v = v.slice(0, -2).trim();
    return v;
  }

  function fileName(p) {
    var v = String(p || '').split('/').pop();
    if (v.slice(-3).toLowerCase() === '.md') v = v.slice(0, -3);
    return v;
  }

  function buildReportCard(c) {
    var box = el('div', 'cc');
    var head = el('div', 'cc-head');
    head.appendChild(el('div', 'cc-h', '#' + c.id));
    var skip = el('button', 'cc-skip', '忽略'); skip.type = 'button';
    skip.onclick = function () {
      if (!window.confirm('忽略这张卡？')) return;
      decideCard(c.id, 'reject');
    };
    head.appendChild(skip);
    box.appendChild(head);

    box.appendChild(el('div', 'cc-label', '你问的'));
    box.appendChild(el('div', 'cc-ask', String(c.original_text || '')));

    box.appendChild(el('div', 'cc-label', '当时答成'));
    var full = stripUiNoise(c.ai_claim);
    var isOpen = !!wrongOpen[c.id];
    var wrong = el('div', 'cc-wrong' + (isOpen ? ' open' : ''));
    if (isOpen) wrong.textContent = full;
    else {
      wrong.appendChild(document.createTextNode(full.slice(0, 42) + (full.length > 42 ? '…' : '')));
      wrong.appendChild(el('span', 'cc-more-inline', '　点开看'));
    }
    wrong.onclick = function () {
      if (wrongOpen[c.id]) delete wrongOpen[c.id]; else wrongOpen[c.id] = 1;
      renderTasks();
    };
    box.appendChild(wrong);

    box.appendChild(el('div', 'cc-label', '那正确的是？'));
    var input = el('input', 'cc-input');
    input.type = 'text';
    input.placeholder = '写一句就行，不写也能过';
    input.value = draftAnswers[c.id] || '';
    input.oninput = function () { draftAnswers[c.id] = input.value; };
    box.appendChild(input);

    var btns = el('div', 'cc-btns');
    var go = el('button', 'go', '记下正确答案'); go.type = 'button';
    go.onclick = function () {
      var v = String(draftAnswers[c.id] || '').trim();
      // 填了走 edit：正确说法写进 fact_index，那条错答案只留在卡片里，绝不入库。
      // 没填走 accept：只把卡收掉，不产生任何事实条目。
      decideCard(c.id, v ? 'edit' : 'accept', v, '');
    };
    var later = el('button', '', '先放着'); later.type = 'button';
    later.onclick = function () { deferredIds[c.id] = 1; renderTasks(); };
    btns.appendChild(go); btns.appendChild(later);
    box.appendChild(btns);
    return box;
  }

  function buildQuoteCard(c) {
    var box = el('div', 'cc');
    var head = el('div', 'cc-head');
    head.appendChild(el('div', 'cc-h', '#' + c.id));
    var skip = el('button', 'cc-skip', '跳过'); skip.type = 'button';
    skip.onclick = function () { decideCard(c.id, 'reject'); };
    head.appendChild(skip);
    box.appendChild(head);

    var q = el('div', 'cc-quote');
    renderQuote(q, c.original_text, c.ai_claim);
    box.appendChild(q);

    var src = fileName(c.doc_path);
    box.appendChild(el('div', 'cc-src', src ? '原文 · ' + src + ' · 上下滑动看前后几行' : '原文'));

    var btns = el('div', 'cc-btns');
    var go = el('button', 'go', '记下这句'); go.type = 'button';
    go.onclick = function () { decideCard(c.id, 'accept'); };
    btns.appendChild(go);
    box.appendChild(btns);
    return box;
  }

  function renderCards() {
    var visible = allCards.filter(function (c) { return !deferredIds[c.id]; });
    if (!visible.length) {
      taskList.appendChild(el('p', 'quiet', '没有要确认的，翻翻别处吧。'));
      return;
    }
    var groups = groupConfirmCards(visible);
    taskList.appendChild(el('p', 'cc-note', groups.length + ' 组 · ' + visible.length + ' 条待你看'));
    groups.forEach(function (g) {
      var wrap = el('div', 'cc-group');
      var head = el('div', 'cc-group-h');
      head.appendChild(el('div', 'cc-group-t', g.label));
      head.appendChild(el('div', 'cc-group-n',
        g.cards.length + ' 条 · ' + (g.day ? g.day.slice(5).replace('-', '/') : '')));
      wrap.appendChild(head);
      if (g.src) wrap.appendChild(el('div', 'cc-group-src', '来自 ' + g.src));

      var body = el('div', 'cc-group-body');
      var open = !!expandedGroups[g.key];
      var shown = open ? g.cards : g.cards.slice(0, 1);
      shown.forEach(function (c) {
        body.appendChild(c.kind === 'user_report' ? buildReportCard(c) : buildQuoteCard(c));
      });
      wrap.appendChild(body);

      if (g.cards.length > 1) {
        var more = el('button', 'cc-more', open ? '收起' : '展开其余 ' + (g.cards.length - 1) + ' 条');
        more.type = 'button';
        more.onclick = function () {
          if (expandedGroups[g.key]) delete expandedGroups[g.key];
          else expandedGroups[g.key] = 1;
          renderTasks();
        };
        wrap.appendChild(more);
      }
      taskList.appendChild(wrap);
    });
    taskList.appendChild(el('p', 'cc-note', '确认过的进档案，你的原话一个字都不改。'));
    var deferredN = Object.keys(deferredIds).length;
    if (deferredN) {
      taskList.appendChild(el('p', 'cc-note', '有 ' + deferredN + ' 条先放着，下次打开还在。'));
    }
  }

  function renderTasks() {
    taskList.textContent = '';
    if (taskTab === 'confirm') { renderCards(); return; }
    var list = allTasks.filter(function (t) {
      if (taskTab === 'open') return t.status === 'pending' || t.status === 'processing';
      return t.status === 'completed' || t.status === 'failed';
    });
    if (!list.length) {
      taskList.appendChild(el('p', 'quiet',
        taskTab === 'open' ? '太棒了，当前没有需要处理的待办任务。' : '历史空空如也。'));
      return;
    }
    list.forEach(function (t) { taskList.appendChild(taskCard(t)); });
  }

  var lastTaskFetch = 0;

  function setTaskTab(tab) {
    taskTab = tab;
    [['tabConfirm', 'confirm'], ['tabOpen', 'open'], ['tabDone', 'done']].forEach(function (x) {
      var b = $(x[0]), on = x[1] === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    // 切到任务页签时，数据超过 8 秒就重拉：否则对话里新建的任务看不到
    if (tab !== 'confirm' && Date.now() - lastTaskFetch > 8000) { loadTasks(); return; }
    renderTasks();
  }

  function loadTasks() {
    if (!activeKey) {
      taskList.textContent = '';
      taskList.appendChild(el('p', 'quiet', '请先在设置里输入访问密钥。'));
      return;
    }
    taskList.textContent = '';
    taskList.appendChild(el('p', 'quiet', '加载中…'));
    var okT = false, okC = false;
    var tP = api('/m/api/tasks/list').then(function (d) {
      allTasks = (d && d.tasks) || []; okT = true;
    }).catch(function () {});
    var cP = kit('cards?status=pending').then(function (d) {
      allCards = (d && d.cards) || []; okC = true;
    }).catch(function () {});
    Promise.all([tP, cP]).then(function () {
      if (!okT && !okC) {
        taskList.textContent = '';
        taskList.appendChild(el('p', 'quiet', '加载失败，稍后再试。'));
        return;
      }
      lastTaskFetch = Date.now();
      renderTasks();
    });
  }

  $('tabConfirm').addEventListener('click', function () { setTaskTab('confirm'); });

  // ---------- 档案库：目录树 + 一字不改的原文 ----------
  var archiveData = null, expanded = {};

  function renderArchiveStats(d) {
    $('archiveStats').textContent = d.total_docs + ' 篇 · ' + num(d.total_chars) +
      ' · ' + (d.categories || []).length + ' 类 · 待确认 ' + d.pending_cards +
      ' 条 · 小抄 ' + d.pinned_facts + ' 条 · 索引 ' + (d.indexed_facts || 0) + ' 条';
  }
  function loadArchive() {
    kit('stats').then(renderArchiveStats).catch(function () {});
    kit('tree').then(function (d) {
      archiveData = d;
      // 默认全折叠：点目录才展开，不一次性铺满
      renderTree();
    }).catch(function (e) { $('archiveTree').textContent = '读取失败：' + (e && e.message); });
  }
  function renderTree() {
    var box = $('archiveTree'); box.textContent = '';
    if (!archiveData) return;
    var q = ($('archiveQ').value || '').trim().toLowerCase();
    function walk(n, depth) {
      if (n.file) {
        if (q && n.name.toLowerCase().indexOf(q) < 0) return;
        var row = el('div', 'tree-row');
        row.style.paddingLeft = (depth * 13) + 'px';
        var nm = el('span', 'kmain', n.name);
        nm.addEventListener('click', function () { openDoc(n.doc_id); });
        row.appendChild(nm);
        if (n.ai_generated) row.appendChild(el('span', 'badge ai', 'AI 生成'));
        if (n.corrected) row.appendChild(el('span', 'badge', '已更正'));
        row.appendChild(el('span', 'knum', num(n.chars)));
        box.appendChild(row);
        return;
      }
      var r = el('div', 'tree-row');
      r.style.paddingLeft = (depth * 13) + 'px';
      r.appendChild(el('span', 'kmain', (expanded[n.path] ? '▾ ' : '▸ ') + n.name));
      r.appendChild(el('span', 'knum', n.docs + ' 篇'));
      r.addEventListener('click', function () {
        expanded[n.path] = !expanded[n.path]; renderTree();
      });
      box.appendChild(r);
      if (expanded[n.path]) (n.children || []).forEach(function (c) { walk(c, depth + 1); });
    }
    (archiveData.tree.children || []).forEach(function (c) { walk(c, 0); });
  }
  $('archiveQ').addEventListener('input', renderTree);

  function dailyNoteOf(content) {
    var m = String(content || '').match(/Inbox：[^\n]*\n\n([\s\S]*)$/);
    return m ? m[1].trim() : String(content || '').trim();
  }

  function openDoc(id) {
    $('docModal').classList.add('on');
    $('docTitle').textContent = '加载中…';
    $('docBody').textContent = '';
    $('docCorrect').textContent = '';
    kit('doc?id=' + encodeURIComponent(id)).then(function (d) {
      var x = d.doc;
      var isDaily = x.category === '日常记录';
      // 日常记录标题只给时间；正文只出现一次，不再把同一句话塞进编辑框重复一遍。
      $('docTitle').textContent = isDaily
        ? bjDot(x.recorded_at || x.created_at)
        : (x.title || '原文');
      $('docMeta').textContent = x.category + ' / ' + x.path +
        '\n' + num(x.chars) + ' · 存入 ' + bjText(x.created_at) +
        ' · 事发 ' + (x.occurred_at || '未标注') + ' · 写下 ' + (x.recorded_at ? bjText(x.recorded_at) : '未标注') +
        (x.ai_generated ? ' · AI 生成' : ' · 原文');
      var box = $('docCorrect');
      if (isDaily) {
        var note = dailyNoteOf(x.content);
        $('docMeta').style.display = 'none';
        $('docMode').style.display = 'none';
        $('docRender').textContent = '';
        $('docRender').appendChild(el('div', 'daily-note', note));
        $('docBody').textContent = note;
        $('docBody').style.display = 'none';
        $('docRender').style.display = '';

        var edit = el('button', 'btn', '改'); edit.type = 'button';
        var del = el('button', 'btn danger-soft', '删除这条'); del.type = 'button';
        edit.onclick = function () {
          $('docRender').textContent = '';
          var ta = document.createElement('textarea');
          ta.rows = 4;
          ta.value = note;
          ta.style.cssText = 'width:100%;min-height:96px;padding:10px;font:inherit;' +
            'border:1px solid var(--line);border-radius:10px;background:var(--raise);color:var(--ink)';
          $('docRender').appendChild(ta);
          box.textContent = '';
          var save = el('button', 'btn', '保存'); save.type = 'button';
          var cancel = el('button', 'btn ghost', '取消'); cancel.type = 'button';
          save.onclick = function () {
            if (!ta.value.trim()) return;
            post('daily/update', { doc_id: id, text: ta.value.trim() })
              .then(function () {
                $('docModal').classList.remove('on');
                loadToday(); loadArchive();
              })
              .catch(function (e) { window.alert('修改失败：' + (e && e.message)); });
          };
          cancel.onclick = function () { openDoc(id); };
          var er = el('div', 'cc-btns'); er.appendChild(save); er.appendChild(cancel);
          box.appendChild(er);
          ta.focus();
        };
        del.onclick = function () {
          if (!window.confirm('删除这条日常记录？原文会软删除，可在归档里找回。')) return;
          post('daily/delete', { doc_id: id })
            .then(function () {
              $('docModal').classList.remove('on');
              loadToday(); loadArchive();
            })
            .catch(function (e) { window.alert('删除失败：' + (e && e.message)); });
        };
        var row = el('div', 'cc-btns'); row.appendChild(edit); row.appendChild(del);
        box.appendChild(row);
      } else {
        $('docMeta').style.display = '';
        $('docMode').style.display = '';
        renderMd(x.content.slice(0, 30000), $('docRender'));
        if (x.content.length > 30000) {
          $('docRender').appendChild(el('div', 'subtle', '已显示前 3 万字，点右上「原文」可看纯文本全文。'));
        }
        $('docBody').textContent = x.content.slice(0, 80000) +
          (x.content.length > 80000 ? '\n\n…（仅预览前 8 万字）' : '');
        $('docRender').style.display = '';
        $('docBody').style.display = 'none';
        $('docMode').textContent = '排版';
        $('docMode').classList.add('on');
        (d.corrections || []).forEach(function (c) {
          box.appendChild(el('div', 'subtle', '更正于 ' + bjText(c.edited_at) + '：' + c.old_text + ' → ' + c.new_text));
        });
        var i1 = inp('要改的旧字（原话保留）'), i2 = inp('改成什么');
        var btn = el('button', 'btn', '改这条（留痕）'); btn.type = 'button';
        btn.onclick = function () {
          if (!i1.value.trim() || !i2.value.trim()) return;
          post('correct', { doc_id: id, old_text: i1.value.trim(), new_text: i2.value.trim() })
            .then(function () { i1.value = ''; i2.value = ''; openDoc(id); loadArchive(); })
            .catch(function (e) { window.alert('失败：' + (e && e.message)); });
        };
        box.appendChild(i1); box.appendChild(i2); box.appendChild(btn);
      }
    }).catch(function (e) { $('docBody').textContent = '读取失败：' + (e && e.message); });
  }
  $('docClose').addEventListener('click', function () { $('docModal').classList.remove('on'); });
  $('docModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.remove('on');
  });

  // ---------- 数据增补：选文件即入库，大文件自动切片 + 挂云端任务 ----------
  function uploadFiles(files) {
    var cat = ($('upCategory').value || '').trim() || 'uncategorized';
    var occ = ($('upOccurred').value || '').trim();
    var st = $('upStatus');
    var total = 0, done = 0, failed = 0;
    Array.prototype.forEach.call(files, function (f) {
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result || '');
        var CH = 800000;
        var parts = [];
        for (var i = 0; i < text.length; i += CH) parts.push(text.slice(i, i + CH));
        if (!parts.length) parts = [''];
        total += parts.length;
        parts.forEach(function (chunk, idx) {
          var nm = parts.length > 1 ? (f.name + '_part' + (idx + 1)) : f.name;
          post('upload', {
            path: '手机上传/' + cat + '/' + nm, category: cat, content: chunk,
            occurred_at: occ, source: 'mobile_upload', big_task: parts.length > 1
          }).then(function () {
            done++;
            st.textContent = '已入库 ' + done + '/' + total + (failed ? ' · 失败 ' + failed : '') +
              (parts.length > 1 ? ' · 已挂云端任务' : '');
            if (done + failed === total) { loadArchive(); loadBigTasks(); loadTasks(); }
          }).catch(function (e) {
            failed++;
            st.textContent = '已入库 ' + done + '/' + total + ' · 失败 ' + failed + '（' + (e && e.message) + '）';
          });
        });
      };
      reader.readAsText(f, 'utf-8');
    });
    if (files.length) st.textContent = '正在上传…';
  }
  $('upPick').addEventListener('click', function () { $('fileInput').click(); });
  $('fileInput').addEventListener('change', function () {
    if (this.files && this.files.length) uploadFiles(this.files);
    this.value = '';
  });

  // ---------- 后台大任务 ----------
  function loadBigTasks() {
    kit('tasks').then(function (d) {
      var box = $('bigTasks'); box.textContent = '';
      var st = d.by_status || {};
      box.appendChild(el('div', 'subtle', '待领 ' + (st.pending || 0) + ' · 处理中 ' +
        (st.processing || 0) + ' · 已完成 ' + (st.completed || 0) + ' · 失败 ' + (st.failed || 0)));
      (d.tasks || []).slice(0, 20).forEach(function (t) {
        var r = el('div', 'krow');
        r.appendChild(el('span', 'dot ' + t.status));
        r.appendChild(el('span', 'kmain', '#' + t.id + ' ' + t.title));
        r.appendChild(el('span', 'knum', t.status));
        box.appendChild(r);
      });
    }).catch(function () {});
  }

  // ---------- 一页小抄：核心事实（0 token 直答的来源） ----------
  // 参照成熟方案：ChatGPT「Manage memories」的查看/编辑/删除、Letta 的 core memory
  // （常驻上下文、可见可改）、Mem0 的 add/update/delete 生命周期。
  var factEditingKey = null;
  var factEditingSource = 'mobile_manual';
  var factToastTimer = null;

  function factSourceLabel(src) {
    var t = String(src || "");
    if (t === "manual") return "手动";
    if (t === "mobile_manual") return "手机添加";
    if (t.indexOf("confirm_card:") === 0) return "确认卡";
    return t || "手动";
  }

  function showFactToast(text, undoFn) {
    var old = document.getElementById('factToast');
    if (old) old.remove();
    var t = el('div', 'toast'); t.id = 'factToast';
    t.appendChild(el('span', '', text));
    if (undoFn) {
      var b = el('button', '', '撤销'); b.type = 'button';
      b.onclick = function () { t.remove(); undoFn(); };
      t.appendChild(b);
    }
    document.body.appendChild(t);
    clearTimeout(factToastTimer);
    factToastTimer = setTimeout(function () { if (t.parentNode) t.remove(); }, 8000);
  }

  function closeFactModal() {
    $('factModal').classList.remove('on');
    $('factModal').setAttribute('aria-hidden', 'true');
  }

  function openFactModal(f) {
    factEditingKey = f ? f.fact_key : null;
    factEditingSource = f ? (f.source || 'mobile_manual') : 'mobile_manual';
    $('factModalTitle').textContent = f ? '编辑事实' : '添加事实';
    $('factKey').value = f ? f.fact_key : '';
    $('factVal').value = f ? f.value : '';
    $('factHint').textContent = f
      ? '保存后立刻生效。改「问题 / 关键词」会替换原来的问法。'
      : '保存后会立刻用于回答。这里只放你确认过的硬事实，不放聊天记录。';
    $('factModal').classList.add('on');
    $('factModal').setAttribute('aria-hidden', 'false');
    setTimeout(function () { $('factKey').focus(); }, 50);
  }

  function openFactsModal() {
    $('factsModal').classList.add('on');
    $('factsModal').setAttribute('aria-hidden', 'false');
    loadFacts();
  }
  // 历史 = 可以退回的版本列表（Zep/Graphiti 的时序事实）。
  // 原来只把账本打给人看，改错了只能重打一遍；现在每一版配一个「回滚」。
  function openFactHistory(f) {
    kit('facts/history?key=' + encodeURIComponent(f.fact_key)).then(function (d) {
      var rows = d.history || [];
      $('resTitle').textContent = '事实历史：' + String(f.value || '').slice(0, 40);
      var box = $('resBody'); box.textContent = '';
      if (!rows.length) {
        box.textContent = '暂无历史版本（迁移前的旧条目只保留当前值）。';
      }
      rows.forEach(function (h) {
        var ev = h.event === 'add' ? '新增'
          : h.event === 'update' ? '改值'
          : h.event === 'rename' ? '改名'
          : h.event === 'remove' ? '停用'
          : (h.event === 'rollback' ? '回滚' : (h.event || '变更'));
        var line = el('div', 'krow');
        var main = el('div', 'kmain');
        main.textContent = bjText(h.valid_from || h.created_at) + ' · ' + ev + '：' +
          String(h.value || '（空）').slice(0, 120) +
          (h.source ? '（' + factSourceLabel(h.source) + '）' : '');
        line.appendChild(main);
        if (h.id && String(h.value || '').trim() && h.event !== 'remove') {
          var btn = el('button', 'mini-btn', '回滚');
          btn.type = 'button';
          btn.addEventListener('click', function () {
            if (!window.confirm('把「' + f.fact_key + '」退回这一版？\n' + String(h.value).slice(0, 80))) return;
            btn.disabled = true;
            post('facts/rollback', { fact_key: f.fact_key, version_id: h.id })
              .then(function () {
                closeResultModal(); closeFactsModal(); loadFacts();
                setConn('已回滚到 ' + (h.valid_from || ''));
              })
              .catch(function (e) { btn.disabled = false; window.alert('回滚失败：' + (e && e.message)); });
          });
          line.appendChild(btn);
        }
        box.appendChild(line);
      });
      $('resModal').classList.add('on');
    }).catch(function (e) { window.alert('读取历史失败：' + (e && e.message)); });
  }
  // ---------- 升级记录 ----------
  // 参照成熟做法：Keep a Changelog 的四类（界面 / 数据 / 架构 / 修复）+ App 内"What's new"未读点。
  // 内容来自 docs/CHANGELOG.md 构建出的同一份，App 不自己另写一套说法。
  var LOG_SEEN = 'lifeos_changelog_seen_v1';
  var LOG_KIND_CLASS = { '界面': 'k-ui', '数据': 'k-data', '架构': 'k-arch', '修复': 'k-fix',
    '事故': 'k-ops', '事故与加固': 'k-ops' };
  function renderChangelog(cl) {
    var box = $('logBody'); box.textContent = '';
    var days = (cl && cl.days) || [];
    if (cl && cl.intro) box.appendChild(el('p', 'lg-note', cl.intro));
    days.forEach(function (d) {
      box.appendChild(el('div', 'lg-day', (d.date || '') + (d.note ? '（' + d.note + '）' : '')));
      box.appendChild(el('div', 'lg-sub', '共 ' + d.items.length + ' 条 · 北京时间'));
      d.items.forEach(function (it) {
        var item = el('div', 'lg-item');
        var head = el('div');
        var tag = el('span', 'lg-kind ' + (LOG_KIND_CLASS[it.kind] || ''), it.kind || '改动');
        head.appendChild(tag);
        head.appendChild(document.createTextNode(it.title || ''));
        item.appendChild(head);
        if (it.body) item.appendChild(el('div', 'lg-note', it.body));
        box.appendChild(item);
      });
    });
    box.appendChild(el('p', 'lg-sub',
      '源文件 docs/CHANGELOG.md · 构建于 ' + bjText((cl && cl.built_at) || '', true) + '（北京时间）'));
  }
  function openChangelog() {
    $('logModal').classList.add('on');
    $('logModal').setAttribute('aria-hidden', 'false');
    $('logBody').textContent = '';
    var cl = CHANGELOG_DATA;
    if (cl && cl.days && cl.days.length) {
      renderChangelog(cl);
      rememberLogSeen(cl);
      return;
    }
    $('logBody').appendChild(el('p', 'subtle', '加载中…'));
    api('/m/api/changelog').then(function (d) {
      cl = d.changelog || d;
      renderChangelog(cl);
      rememberLogSeen(cl);
    }).catch(function (e) {
      $('logBody').textContent = '读取失败：' + ((e && e.message) || '未知错误');
    });
  }
  function rememberLogSeen(cl) {
    var latest = (cl && cl.days && cl.days[0] && cl.days[0].date) || latestLogDate();
    if (latest) { try { localStorage.setItem(LOG_SEEN, latest); } catch (e) {} }
    markLogSeen();
  }
  function latestLogDate() {
    var host = $('logFold') ? $('logFold').querySelector('[data-latest]') : null;
    return host ? (host.getAttribute('data-latest') || '') : '';
  }
  function markLogSeen() {
    var dot = $('logDot');
    if (!dot) return;
    var seen = '';
    try { seen = localStorage.getItem(LOG_SEEN) || ''; } catch (e) {}
    // 最新日期已经随页面下发（data-latest），红点判定不联网、不需要密钥。
    var latest = (CHANGELOG_DATA && CHANGELOG_DATA.days && CHANGELOG_DATA.days[0] &&
      CHANGELOG_DATA.days[0].date) || latestLogDate();
    dot.hidden = !(latest && latest !== seen);
  }
  function closeLogModal() {
    $('logModal').classList.remove('on');
    $('logModal').setAttribute('aria-hidden', 'true');
  }
  $('logClose').addEventListener('click', closeLogModal);
  $('logModal').addEventListener('click', function () { if (this.classList.contains('on')) closeLogModal(); });

  function closeFactsModal() {
    $('factsModal').classList.remove('on');
    $('factsModal').setAttribute('aria-hidden', 'true');
  }
  $('factsClose').addEventListener('click', closeFactsModal);
  $('factsModal').addEventListener('click', function (e) { if (e.target === this) closeFactsModal(); });

  function loadFacts() {
    kit('facts').then(function (d) {
      var box = $('factList'); box.textContent = '';
      var facts = d.facts || [];
      // 冲突检测：同义问法指向不同答案 = 自相矛盾，先把矛盾摊开给人看。
      kit('facts/conflicts').then(function (c) {
        var n = (c && c.count) || 0;
        if (!n) return;
        var warn = el('p', 'subtle', '有 ' + n + ' 组同义问法指向不同答案，先核对：');
        box.appendChild(warn);
        (c.conflicts || []).slice(0, 6).forEach(function (x) {
          var t = x.items.map(function (i) {
            return i.fact_key + '=' + String(i.value).slice(0, 30);
          }).join(' ｜ ');
          box.appendChild(el('p', 'fact-keys', '「' + x.token + '」：' + t));
        });
      }).catch(function () {});
      if (!facts.length) {
        box.appendChild(el('p', 'subtle', '还没有事实。点上面「添加一条事实」，例如「我的生日」「我母亲叫什么」。'));
        return;
      }
      facts.forEach(function (f) {
        var row = el('div', 'fact-row');
        row.appendChild(el('div', 'fact-value', f.value));
        row.appendChild(el('div', 'fact-keys', '问法：' + f.fact_key));
        row.appendChild(el('div', 'fact-meta', factSourceLabel(f.source) + ' · ' + bjText(f.confirmed_at, true)));
        var acts = el('div', 'fact-actions');
        var edit = el('button', 'mini-btn', '编辑'); edit.type = 'button';
        edit.onclick = function () { openFactModal(f); };
        var hist = el('button', 'mini-btn', '历史'); hist.type = 'button';
        hist.onclick = function () { openFactHistory(f); };
        var del = el('button', 'mini-btn danger', '停用'); del.type = 'button';
        del.onclick = function () {
          // 小抄是 0 token 直答的唯一来源，误删一条就会让整类问题掉进模型瞎猜。
          // 实测 2026-11-05：姓名条目被误停用后，「我叫什么」被答成「你叫庄」。
          if (!window.confirm('停用「' + f.value + '」？\n停用后不再参与回答，但数据不删，可以撤销。')) return;
          post('facts', { fact_key: f.fact_key, remove: true }).then(function () {
            loadFacts(); loadArchive();
            showFactToast('已停用：' + f.value, function () {
              post('facts', {
                fact_key: f.fact_key, value: f.value,
                source: f.source || 'mobile_manual'
              }).then(function () { loadFacts(); loadArchive(); showFactToast('已恢复'); });
            });
          }).catch(function (e) { window.alert('停用失败：' + (e && e.message)); });
        };
        acts.appendChild(edit); acts.appendChild(hist); acts.appendChild(del);
        row.appendChild(acts);
        box.appendChild(row);
      });
    }).catch(function (e) { $('factList').textContent = '读取失败：' + (e && e.message); });
  }

  $('factAdd').addEventListener('click', function () { openFactModal(null); });
  $('factClose').addEventListener('click', closeFactModal);
  $('factCancel').addEventListener('click', closeFactModal);
  $('factModal').addEventListener('click', function (e) { if (e.target === this) closeFactModal(); });
  $('factSave').addEventListener('click', function () {
    var k = $('factKey').value.trim(), v = $('factVal').value.trim();
    if (!k || !v) { window.alert('问法和答案都要填。'); return; }
    var body = { fact_key: k, value: v, source: factEditingSource || 'mobile_manual' };
    if (factEditingKey) body.old_key = factEditingKey;
    post('facts', body).then(function () {
      var wasEdit = !!factEditingKey;
      closeFactModal();
      $('factKey').value = ''; $('factVal').value = '';
      factEditingKey = null; factEditingSource = 'mobile_manual';
      loadFacts(); loadArchive();
      showFactToast(wasEdit ? '已保存修改' : '已添加事实');
    }).catch(function (e) { window.alert('保存失败：' + (e && e.message)); });
  });

  // ---------- 模型洞察：九种卡片，纯统计 ----------
  var KINDS = [
    ['weekly', '每周洞察'], ['money', '金钱图谱'], ['bazi_review', '八字流年'],
    ['relationship', '关系风控'], ['replay', '历史重演'], ['wordfreq', '潜意识词频'],
    ['health', '精力曲线'], ['clone', '语言样本'], ['socratic', '苏格拉底盘问']
  ];
  var curKind = 'weekly';
  function renderKinds() {
    var box = $('insightKinds'); box.textContent = '';
    KINDS.forEach(function (k) {
      var b = el('button', 'chip' + (k[0] === curKind ? ' on' : ''), k[1]);
      b.type = 'button';
      b.onclick = function () { curKind = k[0]; renderKinds(); loadInsights(); };
      box.appendChild(b);
    });
  }
  function loadInsights() {
    kit('insights?kind=' + encodeURIComponent(curKind)).then(function (d) {
      var box = $('insightList'); box.textContent = '';
      if (!(d.cards || []).length) {
        box.appendChild(el('p', 'subtle', '还没有生成，点下面按钮生成一次。')); return;
      }
      (d.cards || []).slice(0, 3).forEach(function (c) {
        var card = el('div', 'ins-card');
        card.appendChild(el('h4', '', c.title));
        card.appendChild(el('pre', '', c.body));
        if (c.evidence) card.appendChild(el('div', 'subtle', '依据：' + c.evidence));
        if (c.kind === 'weekly') {
          var fb = el('div', 'cc-btns');
          var b1 = el('button', '', '有帮助');
          var b2 = el('button', '', '别烦我');
          b1.onclick = function () { post('feedback', { id: c.id, verdict: 'helpful' }).then(loadInsights); };
          b2.onclick = function () { post('feedback', { id: c.id, verdict: 'stop' }).then(loadInsights); };
          fb.appendChild(b1); fb.appendChild(b2); card.appendChild(fb);
        }
        box.appendChild(card);
      });
    }).catch(function () {});
  }
  $('insightGen').addEventListener('click', function () {
    $('insightList').textContent = '统计中…';
    post('insights/generate', { kind: 'all' }).then(function () {
      loadInsights(); loadArchive();
    }).catch(function (e) { $('insightList').textContent = '失败：' + (e && e.message); });
  });
  renderKinds();

  // ---------- 折叠流时间线 ----------
  function loadTimeline() {
    kit('timeline').then(function (d) {
      var box = $('timelineBox'); box.textContent = '';
      if (!(d.years || []).length) { box.appendChild(el('p', 'subtle', '未解析到年份。')); return; }
      (d.years || []).slice(0, 40).forEach(function (y) {
        var r = el('div', 'tree-row');
        r.appendChild(el('span', 'kmain', y.year + ' 年 · ' + y.count + ' 条'));
        var inner = el('div'); inner.style.display = 'none';
        (y.events || []).forEach(function (e) { inner.appendChild(el('div', 'subtle', e)); });
        r.addEventListener('click', function () {
          inner.style.display = inner.style.display === 'none' ? 'block' : 'none';
        });
        box.appendChild(r); box.appendChild(inner);
      });
    }).catch(function () {});
  }

  // ---------- 一键搬家：按分类下载 zip ----------
  function loadExport() {
    kit('export').then(function (d) {
      var box = $('exportList'); box.textContent = '';
      (d.categories || []).forEach(function (c) {
        var r = el('div', 'krow');
        var a = el('span', 'kmain', c.category + ' · ' + c.docs + ' 篇');
        a.addEventListener('click', function () {
          fetch('/m/api/kit/export?category=' + encodeURIComponent(c.category),
            { headers: { authorization: 'Bearer ' + activeKey } })
            .then(function (res) { return res.blob(); })
            .then(function (b) {
              var link = document.createElement('a');
              link.href = URL.createObjectURL(b);
              link.download = 'lifeos-' + c.category + '.zip';
              link.click();
              setTimeout(function () { URL.revokeObjectURL(link.href); }, 5000);
            });
        });
        r.appendChild(a);
        r.appendChild(el('span', 'knum', num(c.chars)));
        box.appendChild(r);
      });
    }).catch(function () {});
  }

  // ---------- 模块开关（敏感模块默认关） ----------
  var MODULES = [
    ['intimate', '私密教练'], ['bazi', '八字命理师'], ['socratic', '苏格拉底盘问'],
    ['replay', '历史重演预警'], ['weekly', '每周主动洞察']
  ];
  function mods() {
    try { return JSON.parse(localStorage.getItem(MOD_STORE) || '{}') || {}; } catch (e) { return {}; }
  }
  function renderSwitches() {
    var box = $('moduleSwitches'); box.textContent = '';
    var m = mods();
    MODULES.forEach(function (x) {
      var r = el('div', 'sw');
      r.appendChild(el('span', '', x[1]));
      var c = document.createElement('input');
      c.type = 'checkbox'; c.checked = !!m[x[0]];
      c.onchange = function () {
        var cur = mods(); cur[x[0]] = c.checked;
        try { localStorage.setItem(MOD_STORE, JSON.stringify(cur)); } catch (e) {}
      };
      r.appendChild(c); box.appendChild(r);
    });
    box.appendChild(el('p', 'subtle', '默认全关。开关只影响本机显示，云端数据不变。'));
  }
  renderSwitches();

  // ---------- 「上一条不对」→ 生成确认卡 ----------
  // 从「＋」面板调用；函数声明是提升的，所以前面的面板可以先用它。
  function markWrong(userText, aiText) {
    var lastUser = String(userText || ''), lastAi = String(aiText || '');
    if (!lastUser) {
      var msgs = chat.querySelectorAll('.msg');
      for (var i = 0; i < msgs.length; i++) {
        var t = msgs[i].textContent || '';
        if (msgs[i].className.indexOf('user') >= 0) lastUser = t;
        else if (msgs[i].className.indexOf('ai') >= 0) lastAi = t;
      }
    }
    if (!lastUser) { setConn('还没有可以标记的对话。'); return; }
    post('cards', { action: 'report', content: lastUser, claim: lastAi })
      .then(function () {
        setConn('已放进「待确认」，点一下卡就能改。');
        loadTasks();
        // 首页收起了任务图标；点「不对」后直接把待确认抽屉打开，
        // 否则用户会停在“已放进待确认”却找不到入口。
        openDrawer(taskDrawer);
      })
      .catch(function (e) { setConn('标记失败：' + (e && e.message)); });
  }

  // 设置抽屉：每个折叠面板都要能点开；需要联网的，展开时才加载
  var FOLD_LOADERS = {
    quotaFold: loadQuota, freeQuotaFold: loadFreeQuotaPlan, healthFold: loadHealthReport, archiveFold: loadArchive,
    bigFold: loadBigTasks, insightFold: loadInsights, costFold: loadCost,
    timelineFold: loadTimeline, exportFold: loadExport,
    moduleFold: renderSwitches, uiFold: renderUiPanels
  };
  Array.prototype.forEach.call(document.querySelectorAll('#setDrawer .fold'), function (fold) {
    var head = fold.querySelector('.fold-h');
    if (!head) return;
    head.addEventListener('click', function () {
      // 「怎么用」和「一页小抄」不在抽屉里展开——内容长，直接弹独立窗口
      if (fold.id === 'guideFold') { openGuide(); return; }
      if (fold.id === 'logFold') { openChangelog(); return; }
      if (fold.id === 'factFold') { openFactsModal(); return; }
      var open = !fold.classList.contains('open');
      fold.classList.toggle('open', open);
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
      var loader = FOLD_LOADERS[fold.id];
      if (open && loader) loader();
    });
  });

  $('btnTasks').addEventListener('click', function () {
    openDrawer(taskDrawer);
    loadTasks();
  });
  $('btnTasks').addEventListener('click', function () { setTaskTab('confirm'); });

  $('tabOpen').addEventListener('click', function () { setTaskTab('open'); });
  $('tabDone').addEventListener('click', function () { setTaskTab('done'); });
  $('resClose').addEventListener('click', closeResultModal);
  $('resModal').addEventListener('click', function (ev) {
    if (ev.target === this) closeResultModal();
  });

  // ---------- 设置 ----------
  // ---------- 额度看板 ----------
  var quotaList = $('quotaList');

  // 各家官方 logo（矢量）。来源：simple-icons；智谱/硅基流动 从官网字标裁出图形。
  var ICON_ZHIPU = '<svg viewBox="0 0 31.5 27" aria-hidden="true"><path d="M16.5376 0.0307374L14.3326 3.13223C14.1617 3.37577 13.9331 3.57415 13.6667 3.71001C13.4004 3.84586 13.1045 3.91504 12.8048 3.9115H0.787598V0.015152H16.5376V0.0307374Z"/><path d="M31.5 0.0321655L12.6 26.5273H0L18.9 0.0321655H31.5Z"/><path d="M14.9624 26.5272L17.1832 23.4101C17.3564 23.1689 17.5856 22.9723 17.8513 22.8368C18.1171 22.7012 18.4119 22.6306 18.7109 22.6308H30.7124V26.5272H14.9624Z"/></svg>';
  var ICON_MODELSCOPE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.667 5.333V8H0v5.333h2.667v-2.666H.5V8.5h2.166v2.166h2.666V8H8V5.333Zm0 8v5.334H8V16H5.333v-2.667Zm13.333-8V8h2.667v2.667h2.666V8.5H23.5v2.166h-2.166v2.666H24V8h-2.667V5.333Zm5.333 8h-2.666V16H16v2.667h5.333zM8 10.667v2.666h2.667v-2.666zm2.667 2.666V16h2.666v-2.667zm2.666 0H16v-2.666h-2.667z"/></svg>';
  var ICON_SILICONFLOW = '<svg viewBox="0 0 53.02 25.35" aria-hidden="true"><path d="M50.7172 0H27.6622C26.3877 0 25.3586 1.03397 25.3586 2.30358V9.21911C25.3586 10.4935 24.3294 11.5227 23.055 11.5227H2.30357C1.02914 11.5227 0 12.5567 0 13.8263V23.0502C0 24.3246 1.03395 25.3538 2.30357 25.3538H25.3586C26.633 25.3538 27.6622 24.3198 27.6622 23.0502V16.1347C27.6622 14.8602 28.6913 13.8311 29.9657 13.8311H50.7172C51.9916 13.8311 53.0207 12.7971 53.0207 11.5275V2.30358C53.0207 1.02916 51.9868 0 50.7172 0Z"/></svg>';
  var ICON_OPENROUTER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.778 1.844v1.919q-.569-.026-1.138-.032-.708-.008-1.415.037c-1.93.126-4.023.728-6.149 2.237-2.911 2.066-2.731 1.95-4.14 2.75-.396.223-1.342.574-2.185.798-.841.225-1.753.333-1.751.333v4.229s.768.108 1.61.333c.842.224 1.789.575 2.185.799 1.41.798 1.228.683 4.14 2.75 2.126 1.509 4.22 2.11 6.148 2.236.88.058 1.716.041 2.555.005v1.918l7.222-4.168-7.222-4.17v2.176c-.86.038-1.611.065-2.278.021-1.364-.09-2.417-.357-3.979-1.465-2.244-1.593-2.866-2.027-3.68-2.508.889-.518 1.449-.906 3.822-2.59 1.56-1.109 2.614-1.377 3.978-1.466.667-.044 1.418-.017 2.278.02v2.176L24 6.014Z"/></svg>';
  var ICON_TENCENT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0a1 1 0 0 1 0 24 1 1 0 0 1 0-24m1.65 1.12c.533.097 1.023.233 1.41.404 6.086 2.686 7.398 9.217 1.603 14.341a3.782 3.782 0 0 1-6.126-1.75 3.66 3.66 0 0 1-.095-1.622c-1.934.6-3.295 2.305-3.524 4.45-.204 1.912.324 4.044 2.056 5.634A11 11 0 1 0 13.65 1.12M2.748 6.21A11 11 0 0 0 8.9 22.55c-5.377-4.022-6.06-8.4-2.43-13.87a2.234 2.234 0 1 0-3.722-2.47m10.157-5.172c4.408 1.33 3.61 5.41 2.447 6.924-.86 1.117-2.922 1.46-3.708 2.238a4.18 4.18 0 0 0-1.212 2.292A5.3 5.3 0 0 1 12 12.258a5.672 5.672 0 0 0 1.404-11.169 11 11 0 0 0-.5-.052"/></svg>';
  var ICON_DEEPSEEK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.748 4.651c-.254-.124-.364.113-.512.233-.051.04-.094.09-.137.137-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.155-.708-.311-.955-.65-.172-.24-.219-.509-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.094.172.187.129.323-.082.28-.18.553-.266.833-.055.179-.137.218-.328.14a5.5 5.5 0 0 1-1.737-1.179c-.857-.828-1.631-1.743-2.597-2.46a12 12 0 0 0-.689-.47c-.985-.957.13-1.743.387-1.836.27-.098.094-.433-.778-.428-.872.003-1.67.295-2.687.685a3 3 0 0 1-.465.136 9.6 9.6 0 0 0-2.883-.101c-1.885.21-3.39 1.1-4.497 2.622C.082 8.776-.231 10.854.152 13.02c.403 2.284 1.568 4.175 3.36 5.653 1.857 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.132-.284 4.994-1.86.47.234.962.328 1.78.398.629.058 1.235-.031 1.705-.129.735-.155.684-.836.418-.961-2.155-1.004-1.682-.595-2.112-.926 1.095-1.295 2.768-3.598 3.284-6.733.05-.346.115-.834.108-1.114-.004-.171.035-.238.23-.257a4.2 4.2 0 0 0 1.545-.475c1.397-.763 1.96-2.016 2.093-3.517.02-.23-.004-.467-.247-.588M11.58 18.168c-2.088-1.642-3.101-2.183-3.52-2.16-.39.024-.32.472-.234.763.09.288.207.487.371.74.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.168-1.361-.801-2.5-1.86-3.301-3.306-.775-1.393-1.225-2.888-1.299-4.482-.02-.385.094-.522.477-.592a4.7 4.7 0 0 1 1.53-.038c2.131.311 3.946 1.264 5.467 2.774.868.86 1.525 1.887 2.202 2.89.72 1.066 1.494 2.082 2.48 2.915.348.291.626.513.892.677-.802.09-2.14.109-3.055-.615zm1.001-6.44a.306.306 0 0 1 .415-.287.3.3 0 0 1 .113.074.3.3 0 0 1 .086.214c0 .17-.136.307-.308.307a.303.303 0 0 1-.306-.307m3.11 1.596c-.2.081-.4.151-.591.16a1.25 1.25 0 0 1-.798-.254c-.274-.23-.47-.358-.551-.758a1.7 1.7 0 0 1 .015-.588c.07-.327-.007-.537-.238-.727-.188-.156-.426-.199-.689-.199a.6.6 0 0 1-.254-.078.253.253 0 0 1-.114-.358 1 1 0 0 1 .192-.21c.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.392.451.462.576.685.915.176.264.336.536.446.848.066.194-.02.353-.25.45"/></svg>';
  // AMD Radeon Cloud：用芯片轮廓，不伪造厂商字标
  var ICON_RADEON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm0 2a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1H6Zm3 4h6v6H9V9Z"/></svg>';

  // 提供商展示配置：各家官方 logo（矢量），统一浅灰、统一视觉尺寸
  // 顺序 = 调用优先级，DeepSeek 最后（付费兜底）
  var QUOTA_PROVIDERS = [
    { key: 'zhipu', name: '智谱 GLM-4-Flash', icon: ICON_ZHIPU, color: '#2D2D2D' },
    { key: 'modelscope', name: '魔搭 Qwen', icon: ICON_MODELSCOPE, color: '#624AFF' },
    { key: 'siliconflow', name: '硅基流动 Qwen', icon: ICON_SILICONFLOW, color: '#6E29F6' },
    { key: 'openrouter', name: 'OpenRouter', icon: ICON_OPENROUTER, color: '#94A3B8' },
    { key: 'tencent', name: '腾讯 MiMo', icon: ICON_TENCENT, color: '#0052D9' },
    { key: 'radeon', name: 'Radeon Cloud', icon: ICON_RADEON, color: '#ED1C24' },
    { key: 'deepseek', name: 'DeepSeek', icon: ICON_DEEPSEEK, color: '#5786FE' }
  ];

  var QUOTA_STORE = 'lifeos_quota_p_v1';
  var quotaRows = {};

  function quotaCacheAll() {
    try { return JSON.parse(localStorage.getItem(QUOTA_STORE) || '{}') || {}; } catch (e) { return {}; }
  }
  function quotaCachePut(id, item) {
    try {
      var all = quotaCacheAll();
      all[id] = { at: Date.now(), available: item.available, unit: item.unit, reachable: item.reachable };
      localStorage.setItem(QUOTA_STORE, JSON.stringify(all));
    } catch (e) {}
  }

  // 状态文案：完全由后端探测结果决定
  function stateText(id, item) {
    if (!item || item.reachable === false) return '不可用';
    if (id === 'deepseek') {
      if (item.available === null || item.available === undefined) return '可用';
      return '余额: ' + item.available + (item.unit ? ' ' + item.unit : '');
    }
    return '免费可用';
  }

  function applyQuota(id, item) {
    var row = quotaRows[id];
    if (!row) return;
    var ok = !!(item && item.reachable !== false);
    row.dot.className = ok ? 'q-dot' : 'q-dot bad';
    row.state.textContent = stateText(id, item);
  }

  // 先铺满：默认绿点 + 免费可用，DeepSeek 显示上次存下的余额
  function buildQuotaRows() {
    quotaList.textContent = '';
    quotaRows = {};
    var cache = quotaCacheAll();

    QUOTA_PROVIDERS.forEach(function (p) {
      var row = el('div', 'q-row');

      var ico = el('span', 'q-icon');
      ico.style.color = p.color || '';
      ico.innerHTML = p.icon;
      row.appendChild(ico);
      row.appendChild(el('span', 'q-name', p.name));

      var dot = el('span', 'q-dot');            // 默认绿
      var state = el('span', 'q-state',
        p.key === 'deepseek'
          ? stateText('deepseek', cache[p.key] || { reachable: true })
          : '免费可用');

      row.appendChild(dot);
      row.appendChild(state);
      quotaList.appendChild(row);

      quotaRows[p.key] = { row: row, dot: dot, state: state };
    });
  }

  // 逐个请求、回来一个刷新一个，不互相等待
  function loadQuota() {
    if (!activeKey) {
      quotaList.textContent = '';
      quotaList.appendChild(el('p', 'quiet', '请先输入访问密钥。'));
      return;
    }

    buildQuotaRows();   // 立刻有内容，不等网络

    QUOTA_PROVIDERS.forEach(function (p) {
      api('/m/api/quota?provider=' + p.key).then(function (d) {
        var item = d.quota || {};
        applyQuota(p.key, item);
        quotaCachePut(p.key, item);
      }).catch(function () {
        applyQuota(p.key, { reachable: false });
      });
    });
  }

  // 免费额度表：每个模型一行，带刷新时间、已用/上限、角色建议与分时段安排。
  function loadFreeQuotaPlan() {
    var box = $('freeQuotaBox');
    box.textContent = '';
    if (!activeKey) { box.appendChild(el('p', 'quiet', '请先输入访问密钥。')); return; }
    box.appendChild(el('p', 'quiet', '加载中…'));
    api('/m/api/quota').then(function (d) {
      box.textContent = '';
      var p = d.free_quota;
      if (!p) { box.appendChild(el('p', 'subtle', '额度计划暂不可用。')); return; }
      box.appendChild(el('p', 'subtle', (p.beijing_time || '') + ' · ' + (p.summary || '')));
      (p.models || []).forEach(function (m) {
        var row = el('div', 'q-row');
        row.appendChild(el('span', 'q-dot' + (m.state === 'exhausted' || m.state === 'low' ? ' bad' : '')));
        row.appendChild(el('span', 'q-name', m.display));
        var amount = m.quota_kind === 'calls' ? (m.used + '/' + m.limit + ' 次')
          : m.quota_kind === 'neurons' ? (m.used + '/' + m.limit + ' neurons')
          : m.quota_kind === 'usage' ? (m.used + ' points')
          : (m.used + ' 次');
        row.appendChild(el('span', 'q-state', m.state_text + ' · ' + amount));
        box.appendChild(row);
        var bits = [m.archive ? '可读档案' : '不读档案', m.reset_text];
        if (m.rpm) bits.push(m.rpm + ' RPM');
        if (m.roles && m.roles.length) bits.push('角色：' + m.roles.join('/'));
        box.appendChild(el('p', 'subtle', bits.join(' · ')));
      });
      if ((p.recommendations || []).length) {
        box.appendChild(el('p', 'subtle', '建议：'));
        p.recommendations.forEach(function (r) {
          box.appendChild(el('p', 'subtle', '· ' + r.task + ' → ' + r.model + '：' + r.reason));
        });
      }
      if ((p.time_slots || []).length) {
        box.appendChild(el('p', 'subtle', '分时段：'));
        p.time_slots.forEach(function (s) {
          box.appendChild(el('p', 'subtle', '· ' + s.time + '：' + s.action));
        });
      }
      if (p.archive_policy) box.appendChild(el('p', 'subtle', p.archive_policy));
    }).catch(function () {
      box.textContent = '';
      box.appendChild(el('p', 'subtle', '读取失败，稍后再试。'));
    });
  }

  // ---------- 健康：昨日同步提醒、一键上传、日报 ----------
  var HEALTH_SHORTCUT = 'LifeOS健康上传';
  var healthAnalyzing = false;
  function healthShortcutUrl() {
    return 'shortcuts://run-shortcut?name=' + encodeURIComponent(HEALTH_SHORTCUT);
  }
  function openHealthShortcut() {
    setConn('正在打开 Shortcuts…');
    window.location.href = healthShortcutUrl();
  }
  function loadHealthStatus() {
    if (!activeKey) return;
    api('/m/api/health/status').then(function (d) {
      if (!d || !d.ok) return;
      if (!d.needs_upload) {
        $('healthNudge').hidden = true;
        if (d.analysis_pending) analyzeHealth();
        return;
      }
      $('healthNudgeText').textContent = d.last_sync_date
        ? ('健康数据还没同步（上次 ' + d.last_sync_date + '）')
        : '健康数据还没同步';
      $('healthNudge').hidden = false;
    }).catch(function () { /* 表还没建好时不打扰 */ });
  }
  function analyzeHealth() {
    if (healthAnalyzing) return;
    healthAnalyzing = true;
    $('healthNudgeText').textContent = '健康数据已同步，正在生成日报…';
    api('/m/api/health/analyze', { method: 'POST', body: JSON.stringify({}) }).then(function (d) {
      healthAnalyzing = false;
      if (d && d.ok) {
        $('healthNudge').hidden = true;
        setConn('健康日报已生成');
        loadHealthReport();
      } else {
        setConn('健康日报生成失败：' + ((d && d.code) || 'unknown'));
      }
    }).catch(function (e) {
      healthAnalyzing = false;
      setConn('健康日报生成失败：' + (e && e.message));
    });
  }
  function loadHealthReport() {
    var box = $('healthBox');
    box.textContent = '';
    if (!activeKey) { box.appendChild(el('p', 'quiet', '请先输入访问密钥。')); return; }
    box.appendChild(el('p', 'quiet', '加载中…'));
    api('/m/api/health/latest').then(function (d) {
      box.textContent = '';
      if (!d || !d.ok) { box.appendChild(el('p', 'subtle', '健康日报暂不可用。')); return; }
      if (!d.day) {
        box.appendChild(el('p', 'subtle', '还没有健康数据。先点上面的「上传昨天数据」。'));
        return;
      }
      if (!d.insight) {
        box.appendChild(el('p', 'subtle', '数据已入库，正在生成日报…'));
        if (!healthAnalyzing) analyzeHealth();
        return;
      }
      var ins = d.insight;
      if (ins.summary) box.appendChild(el('p', '', ins.summary));
      (ins.bullets || []).forEach(function (b) { box.appendChild(el('p', 'subtle', '· ' + b)); });
      if (ins.flag) box.appendChild(el('p', 'subtle', '提醒：' + ins.flag));
      box.appendChild(el('p', 'subtle', '模型：' + (ins.model || '规则兜底')));
      if (d.weather) {
        var w = d.weather;
        var bits = [];
        if (w.temp_min_c != null && w.temp_max_c != null) bits.push('气温 ' + w.temp_min_c + '–' + w.temp_max_c + '°C');
        if (w.precipitation_mm != null) bits.push('降水 ' + w.precipitation_mm + 'mm');
        if (w.pm25 != null) bits.push('PM2.5 ' + w.pm25);
        if (bits.length) box.appendChild(el('p', 'subtle', '天气：' + bits.join(' · ')));
      }
      if (d.week && d.week.length) {
        box.appendChild(el('p', 'subtle', '近 7 天：'));
        d.week.forEach(function (r) {
          var sleep = r.sleep_total_min != null ? (Math.round(Number(r.sleep_total_min) / 6) / 10) + 'h' : '—';
          box.appendChild(el('p', 'subtle', r.date + ' · 步数 ' + (r.steps == null ? '—' : r.steps) +
            ' · 睡眠 ' + sleep + ' · 静息心率 ' + (r.resting_hr == null ? '—' : r.resting_hr)));
        });
      }
    }).catch(function () {
      box.textContent = '';
      box.appendChild(el('p', 'subtle', '健康日报读取失败。'));
    });
  }
  $('healthUploadBtn').addEventListener('click', openHealthShortcut);
  $('healthUpload2').addEventListener('click', openHealthShortcut);
  $('healthLaterBtn').addEventListener('click', function () { $('healthNudge').hidden = true; });

  // ---------- 今日成本 + 分段索引 ----------
  // 付费预算是 Owner 定的硬口径（每天五毛），所以同时给已花 / 上限 / 剩余 / 近 7 天。
  function loadCost() {
    var box = $('costBox'); box.textContent = '';
    if (!activeKey) { box.appendChild(el('p', 'quiet', '请先输入访问密钥。')); return; }
    api('/m/api/cost').then(function (c) {
      var spent = Number(c.spent_today_rmb || 0), limit = Number(c.budget_rmb || 0.5);
      var head = el('div', 'krow');
      head.appendChild(el('div', 'kmain', '今日付费 ' + spent.toFixed(2) + ' 元 / 上限 ' + limit.toFixed(2) + ' 元'));
      head.appendChild(el('div', 'knum', Math.round((c.used_ratio || 0) * 100) + '%'));
      box.appendChild(head);
      box.appendChild(el('p', 'subtle', '剩 ' + Number(c.remaining_rmb || 0).toFixed(2) +
        ' 元 · 今天调用 ' + (c.calls_today || 0) + ' 次（成功 ' + (c.ok_today || 0) + '）' +
        (c.paid_allowed ? '' : ' · 已到上限，只走免费模型')));
      var t = (c.trend7 || []).map(function (x) {
        return String(x.date).slice(5) + ' ' + Number(x.spent).toFixed(2);
      });
      if (t.length) box.appendChild(el('p', 'subtle', '近 7 天：' + t.join(' · ')));
      if ((c.by_provider || []).length) {
        box.appendChild(el('p', 'subtle', '按家：' + c.by_provider.map(function (b) {
          return b.provider + ' ' + b.n + ' 次';
        }).join(' · ')));
      }
      var q = c.d1 || null;
      if (q) {
        box.appendChild(el('p', 'subtle', 'D1 额度（北京 ' + q.day + '）：批量写入 ' +
          q.bulk_rows_written + ' / ' + q.bulk_rows_cap + ' 行，剩 ' + q.bulk_rows_left +
          ' 行；免费档硬上限 写 ' + (q.d1_free_caps.rows_written_per_day / 10000) + ' 万行、读 ' +
          (q.d1_free_caps.rows_read_per_day / 10000) + ' 万行/天'));
      }
      if (c.d1) {
        var d = c.d1;
        box.appendChild(el('p', 'subtle', 'D1 额度（北京 ' + d.day + '）：批量写入 ' +
          d.bulk_rows_written + ' / ' + d.bulk_rows_cap + ' 行，还剩 ' + d.bulk_rows_left +
          ' 行。免费档硬上限：写 10 万行/天、读 500 万行/天。'));
      }
      box.appendChild(el('p', 'subtle', c.note || ''));
    }).catch(function (e) { box.appendChild(el('p', 'subtle', '成本读不到：' + (e && e.message))); });

    kit('index/status').then(function (st) {
      if (st && st.enabled === false) {
        // 分段索引默认关着：检索靠关键词密度 + 已读正文里的分段定位，不再占 D1 额度
        box.appendChild(el('p', 'subtle', st.note || '分段索引未启用（默认）。'));
        return;
      }
      if (st && st.error === 'read_unavailable') {
        box.appendChild(el('p', 'subtle', '分段索引状态今天读不出来（多半是数据库当日额度用尽），索引本身没有丢。'));
        return;
      }
      var row = el('div', 'krow');
      row.appendChild(el('div', 'kmain', '分段索引 ' + (st.coverage || 0) + '%（' +
        (st.indexed_docs || 0) + '/' + (st.total_docs || 0) + ' 篇 · ' + (st.chunks || 0) + ' 段）'));
      box.appendChild(row);
      if ((st.pending_docs || 0) > 0) {
        var btn = el('button', 'mini-btn', '再建一批');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          btn.disabled = true; btn.textContent = '建索引中…';
          post('index/build', { max_chunks: 400 }).then(function (d) {
            btn.disabled = false;
            btn.textContent = (d && d.done) ? '已建完' : '继续建';
            loadCost();
          }).catch(function () { btn.disabled = false; btn.textContent = '再建一批'; loadCost(); });
        });
        box.appendChild(btn);
      }
    }).catch(function () {});
  }

  $('btnSettings').addEventListener('click', function () {
    $('key').value = activeKey;
    openDrawer(setDrawer);
  });

  function connect() {
    setConn('连接中…');
    api('/m/api/ping').then(function () {
      setConn('已连接');
    }).catch(function (e) {
      setConn('连接失败：' + ((e && e.message) || '未知错误'));
    });
  }

  $('keySave').addEventListener('click', function () {
    var v = ($('key').value || '').trim();
    if (!v) { setConn('请先粘贴密钥'); return; }
    activeKey = v;
    try { localStorage.setItem(KEY_STORE, v); } catch (e) {}
    connect();
    loadQuota();
  });

  $('keyClear').addEventListener('click', function () {
    if (!window.confirm('清除这台设备上的访问密钥？云端数据不受影响。')) return;
    activeKey = '';
    try { localStorage.removeItem(KEY_STORE); } catch (e) {}
    $('key').value = '';
    setConn('已清除本机密钥');
  });

  // ---------- 版本号 ----------
  // 注意：BUILD 变量在上面的自愈 IIFE 里，这里是另一个作用域，必须从 meta 读
  var buildMeta = document.querySelector('meta[name="lifeos-build"]');
  var buildId = (buildMeta && buildMeta.getAttribute('content')) || '';
  $('verLine').textContent = 'v2.0 · ' + (buildId || 'unknown');

  // 键盘弹出时把最后一条消息顶上来，别让输入框盖住内容
  input.addEventListener('focus', function () {
    setTimeout(function () {
      chat.scrollTop = chat.scrollHeight;
    }, 250);
  });

  // ---------- 流式发送（打字机） ----------
  // 逐字把 token 写进等待气泡；整条链路挂了就自动回退到普通接口，用户无感。
  function streamOrApi(url, opts) {
    var fallback = function () { return api('/m/api/ai-chat', opts); };
    if (typeof fetch === 'undefined' || typeof ReadableStream === 'undefined') return fallback();
    return fetch(url, {
      method: 'POST',
      headers: { 'authorization': 'Bearer ' + activeKey, 'content-type': 'application/json' },
      body: opts.body
    }).then(function (res) {
      if (!res.ok || !res.body) return fallback();
      var reader = res.body.getReader(), dec = new TextDecoder(), buf = '', acc = '', meta = null;
      var holder = document.querySelector('#chat .msg.ai .typing');
      var bubble = holder ? holder.parentNode : null, live = null;
      if (bubble) {
        bubble.textContent = '';
        bubble.appendChild(el('span', 'label', 'LifeOS'));
        live = el('div', 'md-live');
        bubble.appendChild(live);
      }
      // 逐字出队：每个字 120ms blur 渐显，字间 30ms；积压时自动加速，避免落后于网络
      var pending = [], draining = false;
      function drain() {
        draining = true;
        var ch = pending.shift();
        if (ch === undefined) { draining = false; return; }
        if (live) {
          var sp = document.createElement('span');
          sp.className = 'tk';
          sp.textContent = ch;
          live.appendChild(sp);
          chat.scrollTop = chat.scrollHeight;
        }
        var gap = pending.length > 80 ? 6 : (pending.length > 24 ? 14 : 30);
        setTimeout(drain, gap);
      }
      function enqueue(text) {
        for (var i = 0; i < text.length; i++) pending.push(text.charAt(i));
        if (!draining) drain();
      }
      function pump() {
        return reader.read().then(function (r) {
          if (!r.done) {
            buf += dec.decode(r.value, { stream: true });
            var parts = buf.split('\n\n'); buf = parts.pop() || '';
            parts.forEach(function (chunk) {
              var line = chunk.trim();
              if (line.indexOf('data:') !== 0) return;
              try {
                var o = JSON.parse(line.slice(5).trim());
                if (o.t) { acc += o.t; enqueue(o.t); }
                if (o.done) meta = o;
              } catch (e) {}
            });
            return pump();
          }
          if (!meta) meta = { ok: true, type: 'query', answer: acc, sources: [] };
          if (!meta.answer && acc) meta.answer = acc;
          return meta;
        });
      }
      return pump();
    }).catch(fallback);
  }

  // ---------- Markdown 阅读器（零依赖，纯 DOM，不用 innerHTML） ----------
  // 反引号统一从这里取：外层是 String.raw 模板，直接写会截断整个页面。
  var BT = String.fromCharCode(96);
  function mdInline(parent, text) {
    var re = new RegExp('(\\*\\*[^*]+\\*\\*|' + BT + '[^' + BT + ']+' + BT
      + '|\\*[^*]+\\*|\\[[^\\]]+\\]\\([^)]+\\))', 'g');
    var last = 0, m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var t = m[0], n;
      if (t.slice(0, 2) === '**') { n = document.createElement('strong'); n.textContent = t.slice(2, -2); }
      else if (t.charAt(0) === BT) { n = document.createElement('code'); n.textContent = t.slice(1, -1); }
      else if (t.charAt(0) === '*') { n = document.createElement('em'); n.textContent = t.slice(1, -1); }
      else {
        var mm = t.match(/\[([^\]]+)\]\(([^)]+)\)/);
        n = document.createElement('a'); n.textContent = mm[1]; n.href = mm[2];
        n.target = '_blank'; n.rel = 'noopener noreferrer';
      }
      parent.appendChild(n);
      last = m.index + t.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  function renderMd(text, box) {
    box.textContent = '';
    var lines = String(text || '').split(/\n/);
    var para = [], listEl = null, tableBuf = [], inCode = false, codeBuf = [];
    function flushPara() {
      if (!para.length) return;
      var p = document.createElement('p'); mdInline(p, para.join(' ')); box.appendChild(p); para = [];
    }
    function flushTable() {
      if (!tableBuf.length) return;
      var tb = document.createElement('table');
      tableBuf.forEach(function (row, ri) {
        var tr = document.createElement('tr');
        row.forEach(function (cell) {
          var td = document.createElement(ri === 0 ? 'th' : 'td');
          mdInline(td, cell); tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      box.appendChild(tb); tableBuf = [];
    }
    for (var i = 0; i < lines.length; i++) {
      var L = lines[i];
      if (L.trim().indexOf(BT + BT + BT) === 0) {
        if (inCode) {
          var pre = document.createElement('pre'), c = document.createElement('code');
          c.textContent = codeBuf.join('\n'); pre.appendChild(c); box.appendChild(pre);
          codeBuf = []; inCode = false;
        } else { flushPara(); flushTable(); listEl = null; inCode = true; }
        continue;
      }
      if (inCode) { codeBuf.push(L); continue; }
      if (/^\s*\|.*\|\s*$/.test(L)) {
        flushPara(); listEl = null;
        var cells = L.trim().replace(/^\||\|$/g, '').split('|').map(function (x) { return x.trim(); });
        if (cells.every(function (c) { return /^:?-{2,}:?$/.test(c); })) continue;
        tableBuf.push(cells); continue;
      } else flushTable();
      if (!L.trim()) { flushPara(); listEl = null; continue; }
      var h = L.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        flushPara(); listEl = null;
        var e = document.createElement('h' + Math.min(h[1].length, 4));
        mdInline(e, h[2]); box.appendChild(e); continue;
      }
      if (/^\s*(---|\*\*\*|___)\s*$/.test(L)) { flushPara(); box.appendChild(document.createElement('hr')); continue; }
      var q = L.match(/^>\s?(.*)$/);
      if (q) { flushPara(); var bq = document.createElement('blockquote'); mdInline(bq, q[1]); box.appendChild(bq); continue; }
      var li = L.match(/^\s*([-*+]|\d+\.)\s+(.*)$/);
      if (li) {
        flushPara();
        var ordered = /\d/.test(li[1]);
        if (!listEl || listEl.tagName.toLowerCase() !== (ordered ? 'ol' : 'ul')) {
          listEl = document.createElement(ordered ? 'ol' : 'ul'); box.appendChild(listEl);
        }
        var liEl = document.createElement('li'); mdInline(liEl, li[2]); listEl.appendChild(liEl); continue;
      }
      listEl = null; para.push(L.trim());
    }
    flushPara(); flushTable();
  }

  $('docMode').addEventListener('click', function () {
    var isMd = $('docRender').style.display !== 'none';
    $('docRender').style.display = isMd ? 'none' : '';
    $('docBody').style.display = isMd ? '' : 'none';
    this.textContent = isMd ? '原文' : '排版';
    this.classList.toggle('on', !isMd);
  });

  // ---------- 界面编排：顺序与显示存在云端，改样子不用部署 ----------
  var PANEL_DEFS = [
    ['guideFold', '怎么用'], ['logFold', '升级记录'], ['quotaFold', '模型额度'], ['freeQuotaFold', '免费额度表'], ['healthFold', '健康日报'], ['archiveFold', '档案库'], ['uploadFold', '数据增补'],
    ['bigFold', '后台任务'], ['factFold', '一页小抄'], ['insightFold', '模型洞察'],
    ['timelineFold', '时间线'], ['exportFold', '带走我的数据'], ['moduleFold', '模块开关'],
    ['uiFold', '界面编排'], ['keyFold', '访问密钥']
  ];
  var panelCfg = null;
  // 四个分组的标题节点：在脚本首次执行、DOM 还没被任何重排动过时缓存下来。
  // 2026-11-06 修复：旧 applyPanels 只 appendChild 各个 fold，标题不参与重排，
  // 结果三个分组标题被挤到前面连成一串、条目全平铺在后面（Owner 截图圈出的那块）。
  var GROUP_NODES = Array.prototype.slice.call($('setDrawer').querySelectorAll('.set-group'));
  var PANEL_GROUPS = [
    ['常用', ['guideFold', 'logFold', 'quotaFold', 'freeQuotaFold', 'healthFold', 'costFold']],
    ['档案与数据', ['archiveFold', 'uploadFold', 'bigFold']],
    ['事实与洞察', ['factFold', 'insightFold', 'timelineFold', 'exportFold']],
    ['界面与接入', ['moduleFold', 'uiFold', 'keyFold']]
  ];
  function previewNote() {
    $('uiStatus').textContent = '预览中，点「保存到云端」才会生效。';
  }
  function savePanels() {
    post('ui-config/pending', { panels: panelCfg })
      .then(function () {
        $('uiStatus').textContent = '已放进「待确认」，点「对」才真正生效。';
        loadTasks();
      })
      .catch(function (e) { $('uiStatus').textContent = '保存失败：' + (e && e.message); });
  }
  function applyPanels() {
    var body = $('setDrawer').querySelector('.drawer-body');
    var cfgById = {}, orderById = {};
    panelCfg.forEach(function (p, i) { cfgById[p.id] = p; orderById[p.id] = i; });

    // 1) 先设好每个 fold 的显示 / 展开状态。用 querySelectorAll 全量扫，
    //    costFold（今日成本）不在 PANEL_DEFS 里，旧版因此完全没被处理到。
    Array.prototype.forEach.call(body.querySelectorAll('.fold'), function (n) {
      var p = cfgById[n.id];
      n.style.display = (p && p.visible === false) ? 'none' : '';
      n.classList.toggle('open', !!(p && p.open === true));
      var h = n.querySelector('.fold-h');
      if (h) h.setAttribute('aria-expanded', (p && p.open === true) ? 'true' : 'false');
    });

    // 2) 连分组标题一起按「组标题 → 组内 fold」重排；组内沿用云端编排的先后顺序。
    //    没进编排列表的 fold 排在该组末尾，不会被甩到抽屉最前面。
    PANEL_GROUPS.forEach(function (g, gi) {
      var title = GROUP_NODES[gi];
      if (title) body.appendChild(title);
      var nodes = g[1].map(function (id) { return $(id); }).filter(Boolean);
      nodes.sort(function (a, b) {
        var ia = orderById[a.id] === undefined ? 9999 : orderById[a.id];
        var ib = orderById[b.id] === undefined ? 9999 : orderById[b.id];
        return ia - ib;
      });
      nodes.forEach(function (n) { body.appendChild(n); });
    });
    body.appendChild($('conn')); body.appendChild($('verLine'));
  }
  function renderUiPanels() {
    var box = $('uiPanels'); box.textContent = '';
    var bar = el('div', 'ui-row');
    var save = el('button', 'mini-btn on', '保存到云端（需确认）');
    save.onclick = savePanels;
    var undo = el('button', 'mini-btn', '撤销');
    undo.onclick = function () { loadUiConfig(); $('uiStatus').textContent = '已恢复云端当前配置。'; };
    bar.appendChild(save); bar.appendChild(undo); box.appendChild(bar);
    panelCfg.forEach(function (p, idx) {
      var r = el('div', 'ui-row');
      r.appendChild(el('span', 'kmain', p.name));
      var up = el('button', 'mini-btn', '↑'), dn = el('button', 'mini-btn', '↓');
      var vis = el('button', 'mini-btn', p.visible === false ? '隐藏' : '显示');
      var op = el('button', 'mini-btn', p.open === true ? '默认展开' : '默认折叠');
      up.onclick = function () {
        if (idx > 0) { var t = panelCfg[idx - 1]; panelCfg[idx - 1] = panelCfg[idx]; panelCfg[idx] = t; applyPanels(); renderUiPanels(); previewNote(); }
      };
      dn.onclick = function () {
        if (idx < panelCfg.length - 1) { var t = panelCfg[idx + 1]; panelCfg[idx + 1] = panelCfg[idx]; panelCfg[idx] = t; applyPanels(); renderUiPanels(); previewNote(); }
      };
      vis.onclick = function () {
        panelCfg[idx].visible = p.visible === false ? true : false;
        applyPanels(); renderUiPanels(); previewNote();
      };
      op.onclick = function () {
        panelCfg[idx].open = p.open === true ? false : true;
        applyPanels(); renderUiPanels(); previewNote();
      };
      r.appendChild(up); r.appendChild(dn); r.appendChild(vis); r.appendChild(op); box.appendChild(r);
    });
  }
  function loadUiConfig() {
    kit('ui-config').then(function (d) {
      var cfg = d.config && d.config.panels;
      panelCfg = cfg && cfg.length ? cfg : PANEL_DEFS.map(function (x) {
        return { id: x[0], name: x[1], visible: true, open: false };
      });
      applyPanels(); renderUiPanels();
    }).catch(function () {});
  }

  // 使用指南：云端优先，取不到就用页面自带兜底（没填密钥也能看）
  var GUIDE_FALLBACK = [
    '# 怎么用（精简版）',
    '',
    '完整手册存在云端，数据库当天额度用完了读不出来，先给你一份不联网也能看的。',
    '',
    '## 首页只有三样',
    '- **输入框**：说什么都在这一处。',
    '- **AI 模式**（左边胶囊）：一个面板里选"用哪个模型 + 用哪种口气"。',
    '- **＋**（右边）：增补文件 / 任务对话 / 上一条不对 / 一页小抄 / 任务队列。',
    '',
    '## 三个动作',
    '1. **记**：直接说，判成"记一笔"就存进云端起居注，原文不改、不用确认。',
    '2. **查**：直接问，答案下面给「出处：文件名 · 第 N—M 字」，点开就是那一段。',
    '3. **改判**：每条回答上面那行「我理解成…」，点一下能改成查档案 / 记一笔 / 聊观点 / 派任务。',
    '',
    '## 设置里（左上角 ☰）',
    '- **常用**：怎么用、升级记录、模型额度、今日成本（含 D1 今天还剩多少行额度）。',
    '- **档案与数据**：档案库、数据增补、后台任务。',
    '- **事实与洞察**：一页小抄（可回滚旧版本）、模型洞察、时间线、带走我的数据。',
    '- **界面与接入**：模块开关、界面编排、访问密钥。',
    '',
    '## 两条约定',
    '- 时间一律北京时间；库里存 UTC，只在给你看的时候换算。',
    '- 原话是唯一真东西，其他都是能重抄的草稿；写不进库时先落云端缓冲，恢复后自动补传。'
  ].join('\n');

  function paintGuide(box, text) {
    box.textContent = '';
    renderMd(String(text || GUIDE_FALLBACK).slice(0, 40000), box);
  }
  function loadGuide() {
    var box = $('guideBody');
    kit('guide').then(function (d) {
      paintGuide(box, d.guide && d.guide.content);
    }).catch(function () { paintGuide(box, GUIDE_FALLBACK); });
  }
  function closeGuide() {
    $('guideModal').classList.remove('on');
    $('guideModal').setAttribute('aria-hidden', 'true');
  }
  function openGuide() {
    var box = $('guideModalBody');
    box.textContent = '加载中…';
    $('guideModal').classList.add('on');
    $('guideModal').setAttribute('aria-hidden', 'false');
    if (!activeKey) { paintGuide(box, GUIDE_FALLBACK); return; }
    kit('guide').then(function (d) { paintGuide(box, d.guide && d.guide.content); })
      .catch(function () { paintGuide(box, GUIDE_FALLBACK); });
  }
  $('emptyGuide').addEventListener('click', openGuide);
  // 手册里的入口：想知道"哪天改了什么"，一点就到升级记录
  $('guideLogBtn').addEventListener('click', function () { closeGuide(); openChangelog(); });
  $('guideClose').addEventListener('click', function () {
    $('guideModal').classList.remove('on');
    $('guideModal').setAttribute('aria-hidden', 'true');
  });
  $('guideModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.remove('on');
  });

  // 主动洞察：一周最多一条，本次会话只弹一次，用户可回「别烦我」降频
  function showWeekly() {
    if (!activeKey) return;
    kit('weekly').then(function (d) {
      var c = d.card;
      if (!c || c.feedback) return;
      var t = Date.parse(String(c.created_at || '').replace(' ', 'T') + 'Z');
      if (!isFinite(t) || Date.now() - t > 7 * 86400000) return;
      try {
        if (sessionStorage.getItem('lifeos_weekly_' + c.id)) return;
        sessionStorage.setItem('lifeos_weekly_' + c.id, '1');
      } catch (e) {}
      var box = el('div', 'ins-card');
      box.appendChild(el('h4', '', '本周洞察 · 一条'));
      box.appendChild(el('pre', '', c.body));
      var fb = el('div', 'cc-btns');
      var b1 = el('button', '', '有帮助');
      var b2 = el('button', '', '别烦我');
      b1.onclick = function () {
        post('feedback', { id: c.id, verdict: 'helpful' }).then(function () { box.remove(); });
      };
      b2.onclick = function () {
        post('feedback', { id: c.id, verdict: 'stop' }).then(function () { box.remove(); });
      };
      fb.appendChild(b1); fb.appendChild(b2); box.appendChild(fb);
      chat.appendChild(box);
      chat.scrollTop = chat.scrollHeight;
    }).catch(function () {});
  }
  setTimeout(showWeekly, 600);
  loadUiConfig();

  // ---------- 恢复上次对话（本机） ----------
  if (chatHistory.length) {
    hideEmpty();
    chatHistory.forEach(function (m) {
      if (!m) return;
      if (m.r === 'u') addUser(m.t, true);
      else if (m.r === 'a') addAi(m.t, null, m.meta || '', true,
        { understanding: m.und, question: m.uq, cites: m.cites });
    });
    chat.scrollTop = chat.scrollHeight;
  }

  // ---------- 跨设备会话：本机没有记录时，从云端把上次对话拉回来 ----------
  function pullSession() {
    if (chatHistory.length || !activeKey) return;
    api('/m/api/session/load?session_id=' + encodeURIComponent(sessionId) + '&limit=40', { method: 'GET' })
      .then(function (d) {
        var ms = (d && d.messages) || [];
        if (!ms.length) return;
        hideEmpty();
        ms.forEach(function (m) {
          if (m.r === 'u') addUser(m.t, false);
          else addNote(m.t);
        });
        setConn('已同步云端会话（' + ms.length + ' 条）');
      })
      .catch(function () {});
  }
  function pushSession() {
    if (!activeKey || !chatHistory.length) return;
    if (pushSession.timer) clearTimeout(pushSession.timer);
    pushSession.timer = setTimeout(function () {
      api('/m/api/session/save', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, messages: chatHistory.slice(-40) })
      }).catch(function () {});
    }, 2500);
  }

  // ---------- 启动 ----------
  if (activeKey) {
    connect();
    loadToday();
    loadHealthStatus();
    setTimeout(pullSession, 1200);
  } else {
    setConn('未连接，请先输入访问密钥');
    openDrawer(setDrawer);
  }
})();
</script>
</body>
</html>`;

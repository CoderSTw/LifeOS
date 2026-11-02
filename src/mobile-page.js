// LifeOS mobile page (served by the Worker at /m).
// No secrets, no external assets, and no user content is ever injected as HTML —
// 所有动态内容一律走 textContent，避免把个人档案变成可执行标记。
//
// V5 第 3—4 步：UI 2.0
//   四个底部导航：记一笔 / AI 助理 / 档案库 / 我的（原「问档案」并入 AI 助理）。
//   hash 路由可刷新恢复、可后退；档案库与我的页面全部读真实 D1/KV 接口。

export const MOBILE_MANIFEST = {
  name: "LifeOS 手机入口",
  short_name: "LifeOS",
  start_url: "/m",
  scope: "/m",
  display: "standalone",
  background_color: "#f5f5f7",
  theme_color: "#111827",
  icons: [
    { src: "/m/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }
  ]
};

export const MOBILE_ICON = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">',
  '<rect width="180" height="180" rx="40" fill="#111827"/>',
  '<path d="M52 44h18v74h52v18H52z" fill="#f9fafb"/>',
  '<circle cx="132" cy="52" r="12" fill="#9ca3af"/>',
  '</svg>'
].join("");

export const MOBILE_HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#f5f5f7">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="LifeOS">
<link rel="icon" href="/m/icon.svg" type="image/svg+xml">
<link rel="manifest" href="/m/manifest.webmanifest">
<link rel="apple-touch-icon" href="/m/icon.svg">
<title>LifeOS</title>
<style>
:root{
  color-scheme:light dark;
  /* ---- UX 2.0 设计令牌：颜色 ---- */
  --bg:#f4f4f6;--card:#ffffff;--text:#111827;--muted:#6b7280;--faint:#9ca3af;
  --line:#e6e7ea;--line2:#d5d7dc;--ink:#111827;--ink2:#374151;--on-ink:#ffffff;
  --ok:#0f6b4f;--err:#b3261e;--warn:#8a5300;--soft:#f5f5f7;--chip:#eef0f3;
  --ok-soft:rgba(15,107,79,.10);--err-soft:rgba(179,38,30,.09);--warn-soft:rgba(138,83,0,.10);
  /* ---- 字号 / 字重 / 行高 ---- */
  --fs-xs:12px;--fs-sm:13px;--fs-base:15px;--fs-body:16.5px;--fs-lg:17px;--fs-xl:20px;--fs-2xl:22px;
  --fw-reg:400;--fw-med:550;--fw-semi:640;--fw-bold:720;
  --lh-tight:1.35;--lh-normal:1.55;--lh-read:1.85;
  /* ---- 间距 ---- */
  --sp-1:4px;--sp-2:8px;--sp-3:12px;--sp-4:16px;--sp-5:20px;--sp-6:24px;--sp-7:32px;
  /* ---- 圆角 / 控件 / 宽度 ---- */
  --r-xs:8px;--r-sm:10px;--r-md:14px;--r-lg:18px;--r-xl:22px;--r-pill:999px;
  --ctl-h:46px;--btn-h:46px;--input-h:46px;--nav-h:56px;
  --page-max:760px;--page-pad:16px;
  /* ---- 阴影 / 动效 ---- */
  --shadow-1:0 1px 2px rgba(16,24,40,.04);
  --shadow-2:0 12px 34px rgba(16,24,40,.12);
  --dur-fast:140ms;--dur:220ms;--ease:cubic-bezier(.2,.7,.2,1);
}
@media (prefers-color-scheme:dark){:root{
  --bg:#0b0d12;--card:#15181f;--text:#e8eaed;--muted:#9aa2af;--faint:#6b7280;
  --line:#242832;--line2:#343b49;--ink:#e8eaed;--ink2:#c7ccd6;--on-ink:#111827;
  --ok:#4ade80;--err:#f87171;--warn:#fbbf24;--soft:#1a1e27;--chip:#242935;
  --ok-soft:rgba(74,222,128,.12);--err-soft:rgba(248,113,113,.12);--warn-soft:rgba(251,191,36,.12);
  --shadow-1:0 1px 2px rgba(0,0,0,.35);--shadow-2:0 14px 36px rgba(0,0,0,.45);
}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;padding:0;background:var(--bg);color:var(--text)}
body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;font-size:17px;line-height:1.55;-webkit-text-size-adjust:100%}
.shell{min-height:100dvh;display:flex;flex-direction:column}
.wrap{flex:1;width:100%;max-width:var(--page-max);margin:0 auto;padding:calc(12px + env(safe-area-inset-top)) var(--page-pad) calc(var(--nav-h) + 30px + env(safe-area-inset-bottom))}
@media (min-width:1080px){.wrap{max-width:860px;padding-top:calc(20px + env(safe-area-inset-top))}}
header.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 2px 2px}
.brand{font-size:var(--fs-2xl);font-weight:var(--fw-bold);letter-spacing:.1px;line-height:1.25}
.sub{font-size:var(--fs-sm);color:var(--muted);margin-top:1px}
.pill{font-size:var(--fs-xs);line-height:1;padding:7px 10px;border-radius:var(--r-pill);background:var(--chip);color:var(--ink2);white-space:nowrap}
.pill.ok{background:var(--ok-soft);color:var(--ok)}
.pill.err{background:var(--err-soft);color:var(--err)}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r-xl);padding:18px;margin:10px 0;box-shadow:var(--shadow-1)}
h1{font-size:var(--fs-2xl);line-height:var(--lh-tight);margin:0 0 6px;font-weight:var(--fw-bold);letter-spacing:-.1px}
h2{font-size:var(--fs-base);margin:22px 0 8px;font-weight:var(--fw-semi);color:var(--ink);letter-spacing:.1px}
h3{font-size:14px;margin:14px 0 4px;font-weight:var(--fw-med);color:var(--ink2)}
p{margin:8px 0}
.hint{font-size:var(--fs-sm);color:var(--muted);line-height:1.6}
.note{font-size:12.5px;color:var(--faint);line-height:1.55;margin-top:8px;word-break:break-word}
.msg{min-height:20px;font-size:var(--fs-sm);margin:8px 0 0;color:var(--muted);word-break:break-word}
.msg.ok{color:var(--ok)}.msg.err{color:var(--err)}
textarea{width:100%;min-height:132px;resize:vertical;border:1px solid var(--line2);border-radius:var(--r-md);background:var(--bg);color:var(--text);padding:13px 14px;font:inherit;font-size:17px;line-height:1.6;outline:none;transition:border-color var(--dur-fast) var(--ease),box-shadow var(--dur-fast) var(--ease)}
textarea::placeholder,input::placeholder{color:var(--faint)}
textarea:focus{border-color:var(--ink);box-shadow:0 0 0 3px rgba(17,24,39,.08)}
input[type=text],input[type=search],input[type=number]{width:100%;min-height:var(--input-h);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--bg);color:var(--text);padding:0 13px;font:inherit;font-size:16px;outline:none;transition:border-color var(--dur-fast) var(--ease),box-shadow var(--dur-fast) var(--ease)}
input:focus{border-color:var(--ink);box-shadow:0 0 0 3px rgba(17,24,39,.08)}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px}
.row.wraprow{flex-wrap:wrap}
button{font:inherit}
.primary,.ghost,.link,button{-webkit-tap-highlight-color:transparent}
.primary{min-height:var(--btn-h);padding:0 20px;border:0;border-radius:var(--r-md);background:var(--ink);color:var(--on-ink);font-size:var(--fs-body);font-weight:var(--fw-semi);cursor:pointer;touch-action:manipulation;transition:transform var(--dur-fast) var(--ease),opacity var(--dur-fast) var(--ease)}
.primary:active{transform:scale(.985);opacity:.9}
.primary:disabled{opacity:.45;cursor:default;transform:none}
.ghost{min-height:42px;padding:0 14px;border:1px solid var(--line2);border-radius:var(--r-md);background:transparent;color:var(--ink);font-size:var(--fs-base);cursor:pointer;touch-action:manipulation;transition:background var(--dur-fast) var(--ease),border-color var(--dur-fast) var(--ease)}
.ghost:active{background:var(--soft)}
.ghost:disabled{opacity:.45}
.link{border:0;background:none;color:var(--muted);text-decoration:underline;text-underline-offset:3px;padding:8px 0;font-size:var(--fs-sm);cursor:pointer}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px;border-radius:6px}
.hidden{display:none !important}
.keyrow{display:flex;gap:8px;align-items:stretch;margin-top:10px}
.chip{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-xs);padding:4px 9px;border-radius:var(--r-pill);background:var(--chip);color:var(--ink2);white-space:nowrap}
.chip.confirmed{background:var(--ok-soft);color:var(--ok)}
.chip.draft,.chip.pending_review{background:var(--warn-soft);color:var(--warn)}
.chip.incomplete{background:var(--chip);color:var(--muted)}
.chip.conflict{background:var(--err-soft);color:var(--err)}
.chip.free{background:var(--ok-soft);color:var(--ok)}
.chip.paid{background:var(--warn-soft);color:var(--warn)}
.chip.unknown{background:var(--chip);color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.list{margin:6px 0 0;padding:0;list-style:none}
.list li{border-top:1px solid var(--line);padding:13px 0}
.list li:first-child{border-top:0}
.item{display:flex;flex-direction:column;gap:4px;width:100%;text-align:left;background:none;border:0;padding:0;color:inherit;cursor:pointer;font:inherit}
.item .t{font-size:var(--fs-body);font-weight:var(--fw-med);line-height:1.45;word-break:break-word}
.item .d{font-size:var(--fs-sm);color:var(--muted);line-height:1.55;word-break:break-word}
.item .id{font-size:11.5px;color:var(--faint);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}
button.item:hover .t{text-decoration:underline;text-underline-offset:2px}
.meta{font-size:12.5px;color:var(--muted);margin-top:8px;white-space:pre-wrap;line-height:1.6}
.result{border:1px solid var(--line);border-radius:var(--r-md);padding:12px 13px;font-size:var(--fs-sm);margin-top:10px;background:var(--soft);line-height:1.65;white-space:pre-wrap;word-break:break-word}
.result.ok{border-color:transparent;background:var(--ok-soft);color:var(--ink)}
details.sec{border-top:1px solid var(--line);padding-top:2px;margin-top:8px}
details.sec summary{font-size:var(--fs-sm);color:var(--muted);padding:7px 0;cursor:pointer;list-style:none}
details.sec summary::-webkit-details-marker{display:none}
details.sec summary::before{content:"›";display:inline-block;margin-right:6px;transform:rotate(0deg);transition:transform var(--dur-fast) var(--ease)}
details.sec[open] summary::before{transform:rotate(90deg)}
.sec-body{white-space:pre-wrap;font-size:var(--fs-sm);line-height:1.65;color:var(--muted);margin:2px 0 6px;word-break:break-word}
/* 页面区块与状态 */
.pagehead{margin:2px 0 4px}
.eyebrow{font-size:var(--fs-xs);letter-spacing:.06em;color:var(--faint);margin:0 0 4px}
.section-label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:26px 2px 8px;font-size:var(--fs-xs);color:var(--faint);letter-spacing:.04em}
.section-label h2{margin:0;font-size:var(--fs-base);color:var(--ink);letter-spacing:.1px}
.statusline{display:flex;align-items:center;gap:8px;font-size:var(--fs-sm);color:var(--muted);min-height:22px}
#saveState{margin:8px 0 0;flex-wrap:wrap}
#assistantStatus{margin:6px 0 0;flex-wrap:wrap}
.dot{width:7px;height:7px;border-radius:50%;background:var(--faint);flex:0 0 auto}
.dot.ok{background:var(--ok)}.dot.warn{background:var(--warn)}.dot.err{background:var(--err)}
.dot.pulse{animation:pulse 1.4s var(--ease) infinite}
@keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.8)}}
.banner{display:flex;align-items:flex-start;gap:10px;border:1px solid var(--line);border-radius:var(--r-md);padding:11px 12px;margin:10px 0;background:var(--soft);font-size:var(--fs-sm);line-height:1.55}
.banner.err{border-color:transparent;background:var(--err-soft);color:var(--err)}
.banner.ok{border-color:transparent;background:var(--ok-soft)}
.banner .b-t{font-weight:var(--fw-med);color:var(--ink)}
.banner.err .b-t{color:var(--err)}
.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px}
.toolbar .grow{flex:1 1 auto}
.searchbar{display:flex;gap:8px;align-items:center;margin:10px 0 4px}
.searchbar input{flex:1 1 auto}
.searchbar button{flex:0 0 auto;min-height:var(--input-h)}
.filter-grid{display:grid;grid-template-columns:110px 1fr;gap:8px;margin:10px 0 4px}
.filter-grid input{min-height:44px}
.filter-grid .span2{grid-column:1 / -1}
@media (max-width:360px){.filter-grid{grid-template-columns:1fr}.filter-grid .span2{grid-column:auto}}
.quiet{font-size:var(--fs-xs);color:var(--faint);line-height:1.55}
.chips.examples{margin-top:8px}
.ex{border:1px solid var(--line);border-radius:var(--r-pill);background:transparent;color:var(--ink2);font-size:var(--fs-sm);padding:7px 12px;min-height:36px;cursor:pointer;text-align:left}
.ex:active{background:var(--soft)}
/* 设置行 */
.setlist{margin:2px 0 0;padding:0;list-style:none}
.setlist li{border-top:1px solid var(--line)}
.setlist li:first-child{border-top:0}
.setrow{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:10px 2px;border:0;background:none;color:inherit;text-align:left;cursor:pointer;font:inherit}
.setrow .lab{flex:1 1 auto;font-size:var(--fs-body);font-weight:var(--fw-med)}
.setrow .val{font-size:var(--fs-sm);color:var(--muted);max-width:54%;text-align:right;word-break:break-word}
.setrow .chev{color:var(--faint);font-size:18px;line-height:1;margin-left:2px}
.setrow:active{background:var(--soft)}
.setrow.static{cursor:default}
.setrow.static:active{background:none}
/* 欢迎与示例 */
.welcome{padding:16px 4px 8px;text-align:center}
.welcome .w-t{font-size:var(--fs-lg);font-weight:var(--fw-semi);margin-bottom:4px}
.welcome .w-d{font-size:var(--fs-sm);color:var(--muted);line-height:1.6}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:10px;margin-top:10px}
.stat{border:1px solid var(--line);border-radius:var(--r-md);padding:11px 12px;background:var(--bg)}
.stat .k{font-size:var(--fs-xs);color:var(--muted)}
.stat .v{font-size:var(--fs-xl);font-weight:var(--fw-bold);margin-top:2px;letter-spacing:.2px}
.bar{height:6px;border-radius:var(--r-pill);background:var(--line);overflow:hidden;margin-top:7px}
.bar i{display:block;height:100%;background:var(--ink)}
.empty{padding:26px 12px;text-align:center;color:var(--faint);font-size:var(--fs-sm);line-height:1.6}
/* 聊天：一屏内可读，长答不强制跳到底部 */
.chat{display:flex;flex-direction:column;gap:10px;margin:12px 0;max-height:52vh;min-height:180px;overflow:auto;padding:2px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scroll-behavior:smooth}
.chat:empty{display:none}
@supports (height:100dvh){.chat{max-height:52dvh}#assistantPlanText{max-height:30dvh}}
.chat .msg{flex:0 0 auto;max-width:93%;padding:10px 13px;border-radius:var(--r-md);font-size:var(--fs-base);line-height:1.6;word-break:break-word;overflow-wrap:anywhere}
.chat .msg.user{align-self:flex-end;background:var(--ink);color:var(--on-ink);white-space:pre-wrap}
.chat .msg.assistant{align-self:flex-start;border:1px solid var(--line);background:var(--card);width:93%}
.chat .msg .lead{font-size:var(--fs-body);font-weight:var(--fw-reg);line-height:1.7}
.chat .msg .lead p:first-child{margin-top:0}
.chat .msg .lead p:last-child{margin-bottom:0}
.chat .msg.user .lead{font-weight:var(--fw-reg)}
.chat .msg .meta{font-size:11.5px;color:var(--muted);margin-top:8px;white-space:pre-wrap;line-height:1.5}
.chat .msg.user .meta{color:var(--on-ink);opacity:.65}
.chat .msg .lead .md-h{margin:12px 0 4px;font-size:var(--fs-body);font-weight:var(--fw-semi)}
.chat .msg .lead ul,.chat .msg .lead ol{margin:6px 0 6px 20px;padding:0}
.chat .msg .lead li{margin:4px 0}
.chat .msg .lead code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13.5px;background:var(--soft);border:1px solid var(--line);border-radius:5px;padding:1px 4px;word-break:break-all}
.chat .msg .lead pre.code{white-space:pre;overflow:auto;background:var(--soft);border:1px solid var(--line);border-radius:var(--r-sm);padding:10px;margin:8px 0;font-size:13px;line-height:1.55;max-width:100%}
.chat .msg .lead pre.code code{background:none;border:0;padding:0;white-space:pre}
.chat .msg .lead .tbl{display:block;width:100%;overflow-x:auto;margin:8px 0}
.chat .msg .lead table{border-collapse:collapse;font-size:13.5px;min-width:100%}
.chat .msg .lead th,.chat .msg .lead td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
.chat .msg .lead th{background:var(--soft);font-weight:var(--fw-semi);white-space:nowrap}
.chat details.sec{border-top:1px solid var(--line);margin-top:8px}
.chat .source{font-size:var(--fs-xs);margin:6px 0}
.chat .src-name{font-size:var(--fs-sm);color:var(--text);word-break:break-word;font-weight:var(--fw-med)}
.chat .src-meta{font-size:var(--fs-xs);color:var(--muted);margin-top:2px;word-break:break-word}
.chat-empty{margin:auto;text-align:center;padding:18px 6px;width:100%}
.chat-empty .ce-t{font-size:var(--fs-lg);font-weight:var(--fw-semi);color:var(--ink)}
.chat-empty .ce-d{font-size:var(--fs-sm);color:var(--muted);margin-top:4px}
.msg-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.msg-actions button{border:1px solid var(--line);background:transparent;color:var(--muted);border-radius:var(--r-pill);font-size:var(--fs-xs);padding:5px 10px;min-height:30px;cursor:pointer}
.msg-actions button:active{background:var(--soft)}
.msg-actions button.ok{color:var(--ok);border-color:transparent;background:var(--ok-soft)}
.assistant-tools{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:2px 0 4px}
.model-chip{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-xs);color:var(--muted);border:1px solid var(--line);border-radius:var(--r-pill);padding:5px 10px;background:var(--card);max-width:100%}
.model-chip .m{color:var(--ink2);font-weight:var(--fw-med);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.composer{position:relative}
.composer textarea{min-height:92px;max-height:220px}
.composer-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px}
.composer-bar .count{font-size:var(--fs-xs);color:var(--faint)}
.composer-bar .actions{display:flex;align-items:center;gap:8px}
.chat-toast{position:sticky;bottom:0;align-self:center;background:var(--ink);color:var(--on-ink);border-radius:var(--r-pill);font-size:var(--fs-xs);padding:6px 12px;margin-top:4px;opacity:.95}
.plan{white-space:pre-wrap;font-size:var(--fs-sm);line-height:1.65;color:var(--text)}
#assistantPlanText{max-height:30vh;overflow:auto;-webkit-overflow-scrolling:touch}
.budget{display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap}
.budget label{display:flex;align-items:center;gap:8px;font-size:var(--fs-sm);color:var(--muted)}
.budget input{width:96px}
.plan-actions{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}
/* 分段控件 */
.seg{display:flex;gap:6px;margin:10px 0 2px;overflow-x:auto;padding-bottom:2px;-webkit-overflow-scrolling:touch}
.seg button{flex:0 0 auto;min-height:36px;padding:0 14px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--card);color:var(--muted);font-size:var(--fs-sm);cursor:pointer;transition:background var(--dur-fast) var(--ease),color var(--dur-fast) var(--ease)}
.seg button.on{background:var(--ink);border-color:var(--ink);color:var(--on-ink);font-weight:var(--fw-semi)}
/* 搜索直接答案 */
.answer{border:1px solid var(--line);border-left:3px solid var(--ink);border-radius:var(--r-md);padding:13px 14px;margin:12px 0;background:var(--card)}
.answer .a-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}
.answer .a-t{font-size:var(--fs-sm);font-weight:var(--fw-semi);color:var(--ink)}
.answer .a-st{font-size:var(--fs-body);line-height:1.65;color:var(--text)}
.answer .a-un{font-size:var(--fs-xs);color:var(--warn);margin-top:8px;line-height:1.55}
.answer .a-next{font-size:var(--fs-xs);color:var(--muted);margin-top:8px}
.answer .a-ev{margin:8px 0 0;padding:0;list-style:none}
.answer .a-ev li{border-top:1px solid var(--line);padding:6px 0;font-size:var(--fs-sm)}
/* 最近活动 */
.act{display:flex;gap:10px;padding:11px 0;border-top:1px solid var(--line)}
.act:first-child{border-top:0}
.act .a-dot{width:7px;height:7px;border-radius:50%;background:var(--line2);margin-top:8px;flex:0 0 auto}
.act .a-body{flex:1 1 auto;min-width:0}
.act .a-t{font-size:var(--fs-base);line-height:1.45;word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.act .a-m{font-size:var(--fs-xs);color:var(--faint);margin-top:2px}
.act .a-k{font-size:var(--fs-xs);color:var(--muted);white-space:nowrap}
.setlist li .hint{padding:0 2px 10px;margin:0}
/* 档案库四层入口 / 阅读 / 待确认 / 模型表 */
.rowbtn{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;width:100%;text-align:left;border:0;border-top:1px solid var(--line);background:none;color:inherit;padding:15px 2px;cursor:pointer;font:inherit}
.rowbtn:hover{background:var(--soft)}
.rb-t{font-size:var(--fs-lg);font-weight:var(--fw-semi);flex:1 1 auto}
.rb-n{font-size:var(--fs-base);color:var(--muted);font-variant-numeric:tabular-nums}
.rb-d{flex:1 0 100%;font-size:var(--fs-sm);color:var(--muted);line-height:1.55}
.rawtext{white-space:pre-wrap;font-size:18px;line-height:1.8;margin:10px 0;word-break:break-word}
.reader{margin:10px 0;padding:14px;border:1px solid var(--line);border-radius:var(--r-md);background:var(--card)}
.reader-body{white-space:pre-wrap;font-size:var(--fs-body);line-height:var(--lh-read);word-break:break-word;overflow-wrap:anywhere}
@media (min-width:1080px){.reader-body{font-size:17px;line-height:1.9}}
/* 使用手册：黑白灰、无卡片瀑布流，只做可读性 */
.md{font-size:var(--fs-body);line-height:var(--lh-read);word-break:break-word;overflow-wrap:anywhere}
.md p{margin:10px 0}
.md .md-h{margin:18px 0 6px;font-size:16px;font-weight:var(--fw-bold);color:var(--ink)}
.md .md-list{margin:8px 0 8px 20px;padding:0}
.md .md-list li{margin:5px 0;line-height:1.7}
.md .md-rule{height:1px;background:var(--line);margin:16px 0}
.md .md-raw{white-space:pre-wrap;font-size:14px;color:var(--muted);margin:6px 0;overflow-x:auto}
.md code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:1px 5px}
.md b{font-weight:var(--fw-bold)}
@media (min-width:1080px){.md{font-size:17px;line-height:1.9}}
.rv{border:1px solid var(--line);border-radius:var(--r-lg);padding:14px;margin:12px 0;background:var(--card)}
.rv-h{font-size:var(--fs-xs);color:var(--muted);margin-bottom:6px}
.rv-raw{white-space:pre-wrap;font-size:var(--fs-body);line-height:1.7;border-left:3px solid var(--line2);padding-left:10px;word-break:break-word}
.rv-sug{white-space:pre-wrap;font-size:14.5px;line-height:1.6;margin-top:10px;background:var(--soft);border-radius:var(--r-sm);padding:10px}
.mt{margin-top:6px}
.mt-row{display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--line);font-size:14.5px}
.mt-head{font-size:var(--fs-xs);color:var(--muted);border-top:0;padding-bottom:2px}
.mt-name{font-weight:var(--fw-med);word-break:break-word}
.mt-q{color:var(--muted);text-align:right;font-size:var(--fs-sm);word-break:break-word}
.statline{margin:10px 0}
.guide{border:1px solid var(--line2);border-radius:var(--r-lg);padding:14px;margin:12px 0;background:var(--bg)}
.guide h3{margin-top:14px}
/* 底部导航 */
nav.bottom{position:fixed;left:0;right:0;bottom:0;z-index:40;background:var(--card);border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom)}
nav.bottom .in{display:flex;max-width:760px;margin:0 auto}
nav.bottom button{flex:1;min-height:58px;border:0;background:none;color:var(--faint);font-size:11.5px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;cursor:pointer;padding:6px 2px}
nav.bottom button svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
nav.bottom button[aria-current="page"]{color:var(--ink);font-weight:680}
nav.bottom button[aria-current="page"] svg{stroke-width:2.1}
.crumbs{font-size:13px;color:var(--muted);margin:2px 0 0}
.crumbs button{border:0;background:none;color:var(--muted);text-decoration:underline;padding:0;font-size:13px;cursor:pointer}
.foot{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:10px 2px 0}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;background:var(--soft);padding:1px 5px;border-radius:5px;word-break:break-all}
@media (max-width:420px){.wrap{padding:12px 12px calc(80px + env(safe-area-inset-bottom))}.card{padding:14px;border-radius:16px}.brand{font-size:20px}}
</style>
</head>
<body>
<div class="shell">
<div class="wrap">
<header class="top">
<div><div class="brand">LifeOS</div><div class="sub" id="subTitle">你的个人档案</div></div>
<div id="conn" class="pill">未连接</div>
</header>

<section id="setup" class="card">
<h1>连接你的 LifeOS</h1>
<p class="hint">输入保存在电脑上的访问密钥。密钥只存在这台设备的浏览器里，不写入页面、URL 或发给第三方。</p>
<div class="keyrow">
<input id="key" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" placeholder="访问密钥">
<button id="saveKey" class="primary" type="button">连接</button>
</div>
<p id="setupMsg" class="msg"></p>
<details class="sec"><summary>密钥在哪里？</summary>
<p class="hint">在电脑的 <code>C:\Users\13071\.lifeos\mobile_access_key.txt</code>。首次使用请打开该文件复制；存入密码管理器后可删除该文件。</p>
</details>
</section>

<main id="app" class="hidden">

<!-- 记一笔 -->
<section id="panelRecord" class="card">
<div class="pagehead">
<h1>记一笔</h1>
<p class="hint">原话先保存，整理交给 AI。不用先选分类，也不会因为 AI 失败而丢掉。</p>
</div>
<textarea id="content" maxlength="10000" placeholder="今天发生了什么？一个想法、一件事、一个待办都可以。" enterkeyhint="return"></textarea>
<p id="saveState" class="statusline"><span class="dot" id="saveDot"></span><span id="saveStateText">还没有内容</span></p>
<div class="composer-bar">
<span id="count" class="count">0 / 10000</span>
<div class="actions">
<button id="send" class="primary" type="button">保存</button>
</div>
</div>
<p id="writeMsg" class="msg"></p>
<p id="queueBadge" class="msg err hidden"></p>
<div id="lastResult" class="result hidden"></div>
<div class="section-label"><h2>最近记录</h2><button id="refreshRecent" class="link" type="button">刷新</button></div>
<p class="hint">原话保存、AI 整理、是否需要你定夺，是三件独立的事。</p>
<ul id="recentList" class="list"></ul>
<p id="recentMsg" class="msg"></p>
<div class="toolbar"><button id="allRaw" class="link" type="button">查看全部原话</button></div>
</section>

<!-- AI 助理 -->
<section id="panelAssistant" class="card hidden">
<div class="pagehead">
<h1>AI 助理</h1>
<p class="hint">问档案、查经历、要建议。轻量快问快答；深度可拆解任务并执行工具。</p>
</div>
<div class="assistant-tools">
<div class="seg" role="tablist" aria-label="助理模式">
<button id="modeLight" class="on" type="button" role="tab">轻量</button>
<button id="modeDeep" type="button" role="tab">深度</button>
</div>
<button id="assistantModelChip" class="model-chip" type="button" title="查看模型与服务">
<span class="dot ok" id="assistantModelDot"></span><span class="m" id="assistantModelName">当前模型读取中…</span>
</button>
</div>
<p id="modeHint" class="hint">轻量：日常快问快答、简单事实、短总结。优先免费模型。</p>
<div id="assistantChat" class="chat"></div>
<div id="chatEmpty" class="chat-empty">
<div class="ce-t">从你的档案里找答案</div>
<div class="ce-d">可以直接问，也可以点一个例子试试</div>
<div class="chips examples">
<button class="ex" type="button" data-q="我今年多少岁？">我今年多少岁？</button>
<button class="ex" type="button" data-q="我什么时候上的大学？">我什么时候上的大学？</button>
<button class="ex" type="button" data-q="我过去在哪些地方工作过？">我过去在哪些地方工作过？</button>
<button class="ex" type="button" data-q="帮我总结一下今年的重要经历。">总结今年的重要经历</button>
</div>
</div>
<div class="composer">
<textarea id="assistantInput" maxlength="2000" placeholder="问一个具体问题，例如：我什么时候开始准备考公的？" enterkeyhint="send"></textarea>
<div class="composer-bar">
<span id="acount" class="count">0 / 2000</span>
<div class="actions">
<button id="assistantStop" class="ghost hidden" type="button">停止</button>
<button id="assistantSend" class="primary" type="button">发送</button>
</div>
</div>
</div>
<p id="assistantStatus" class="statusline" aria-live="polite"></p>
<p id="assistantMsg" class="msg"></p>
<div id="assistantPlan" class="result hidden">
<div id="assistantPlanText" class="plan"></div>
<div class="budget">
<label>本次预算上限（CNY）<input id="assistantBudget" type="number" min="0.01" max="5" step="0.01" inputmode="decimal"></label>
</div>
<div class="plan-actions">
<button id="assistantConfirm" class="primary" type="button">确认执行</button>
<button id="assistantPlanCancel" class="link" type="button">取消</button>
</div>
</div>
<details class="sec" id="assistantHistoryBox"><summary>历史对话</summary>
<ul id="assistantHistory" class="list"></ul>
<div id="assistantServerHistory"></div>
<button id="clearChat" class="link" type="button">清空本机对话记录</button>
</details>
</section>

<!-- 档案库 -->
<section id="panelArchive" class="card hidden">
<div id="archiveCrumb" class="crumbs"></div>
<div id="archiveTabs"></div>
<p id="reviewMsg" class="msg"></p>
<div id="archiveBody"></div>
</section>

<!-- 我的 -->
<section id="panelMe" class="card hidden">
<h1>我的</h1>
<div id="meBody"></div>
<footer class="foot">
<button id="clearKey" class="link" type="button">清除本机密钥</button>
<p class="note">iPhone 安装：Safari → 分享 → 添加到主屏幕。</p>
</footer>
</section>
</main>
</div>

<nav class="bottom hidden" id="bottomNav">
<div class="in">
<button id="navRecord" type="button" data-route="record">
<svg viewBox="0 0 24 24"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg>记一笔</button>
<button id="navAssistant" type="button" data-route="assistant">
<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 1 1-3.2-6.4"/><path d="M8 11h.01M12 11h.01M16 11h.01M8 15s1.2 1.6 4 1.6 4-1.6 4-1.6"/></svg>AI 助理</button>
<button id="navArchive" type="button" data-route="archive">
<svg viewBox="0 0 24 24"><path d="M4 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/></svg>档案库</button>
<button id="navMe" type="button" data-route="me">
<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.4"/><path d="M5 20c0-3.6 3.1-5.6 7-5.6s7 2 7 5.6"/></svg>我的</button>
</div>
</nav>
</div>

<script>
(function () {
  'use strict';
  var STORAGE_KEY = 'lifeos_mobile_key_v1';
  var memoryKey = '';
  var activeKey = '';
  var assistantMode = 'light';

  function $(id) { return document.getElementById(id); }
  function storeGet() { try { return localStorage.getItem(STORAGE_KEY) || ''; } catch (e) { return memoryKey; } }
  function storeSet(v) { memoryKey = v; try { localStorage.setItem(STORAGE_KEY, v); } catch (e) {} }
  function storeClear() { memoryKey = ''; try { localStorage.removeItem(STORAGE_KEY); } catch (e) {} }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = maskSensitive(text);
    return n;
  }
  // 普通界面最小化展示：身份证号与手机号一律打码；原始证据仍可在受控接口里按需取用。
  function maskSensitive(t) {
    return String(t)
      .replace(/\d{17}[\dXx]/g, function (m) { return m.slice(0, 4) + '**********' + m.slice(-4); })
      .replace(/\b1[3-9]\d{9}\b/g, function (m) { return m.slice(0, 3) + '****' + m.slice(-4); });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var now = new Date();
    var diff = now.getTime() - d.getTime();
    if (diff >= 0 && diff < 60000) return '刚刚';
    if (diff >= 0 && diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff >= 0 && diff < 86400000 && d.getDate() === now.getDate()) return '今天 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (diff >= 0 && diff < 172800000) return '昨天 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  // 时间精度必须看得见：年/月/区间/约，都不冒充精确日期
  function dateLabel(date, precision) {
    var s = String(date || '').trim();
    if (!s) return '时间待补';
    if (precision === 'range') return s + '（区间）';
    if (precision === 'approximate' || precision === 'approx') return '约 ' + s;
    if (precision === 'year' || /^\d{4}$/.test(s)) return s.slice(0, 4) + ' 年';
    if (precision === 'month' || /^\d{4}-\d{2}$/.test(s)) {
      var p = s.split('-');
      return p[0] + ' 年 ' + Number(p[1]) + ' 月';
    }
    if (precision && precision !== 'day') return s + '（精度 ' + precision + '）';
    return s;
  }
  function setSaveState(kind, text) {
    var dot = $('saveDot'), tx = $('saveStateText');
    if (!dot || !tx) return;
    dot.className = 'dot' + (kind ? ' ' + kind : '');
    tx.textContent = text;
  }
  function setConn(ok, text) {
    var e = $('conn');
    e.textContent = text;
    e.className = 'pill' + (ok ? ' ok' : (text === '未连接' || text === '连接失败' ? ' err' : ''));
  }
  function setMsg(id, text, kind) {
    var e = $(id);
    e.textContent = maskSensitive(text || '');
    e.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function showSetup(text) {
    $('setup').classList.remove('hidden');
    $('app').classList.add('hidden');
    $('bottomNav').classList.add('hidden');
    if (text) setMsg('setupMsg', text, 'err'); else setMsg('setupMsg', '', '');
  }
  function showApp() {
    $('setup').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('bottomNav').classList.remove('hidden');
  }
  function api(path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    headers['authorization'] = 'Bearer ' + activeKey;
    if (opts.body && !headers['content-type']) headers['content-type'] = 'application/json';
    return fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body, signal: opts.signal })
      .then(function (r) {
        return r.text().then(function (text) {
          var data = {};
          try { data = JSON.parse(text); } catch (e) { data = { error: 'bad_response' }; }
          if (r.status === 401) {
            setConn(false, '密钥无效');
            showSetup('密钥无效或已更换，请重新输入。');
            throw new Error('unauthorized');
          }
          if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
          return data;
        });
      });
  }
  function connect() {
    var v = $('key').value.trim();
    if (!v) { setMsg('setupMsg', '请输入访问密钥。', 'err'); return; }
    activeKey = v;
    setConn(false, '连接中');
    setMsg('setupMsg', '', '');
    api('/m/api/ping').then(function () {
      storeSet(v);
      setConn(true, '已连接');
      setMsg('setupMsg', '', '');
      showApp();
      route();
      // 连上了就先把本机待同步的补传上去（服务端按内容去重，重复提交不会重复建档）
      if (readQueue().length) flushQueue();
    }).catch(function (e) {
      setConn(false, '未连接');
      if (e.message !== 'unauthorized') setMsg('setupMsg', '连接失败：' + e.message, 'err');
    });
  }
  function count() {
    $('count').textContent = $('content').value.length + ' / 10000';
    $('acount').textContent = $('assistantInput').value.length + ' / 2000';
  }
  function recordState() {
    var v = $('content').value.trim();
    if (!v) { setSaveState('', '还没有内容'); return; }
    setSaveState('', '内容在本机，尚未保存到云端');
  }

  // ---------------- 路由（hash 可刷新恢复、可后退） ----------------
  var PAGES = { record: 'panelRecord', assistant: 'panelAssistant', archive: 'panelArchive', me: 'panelMe' };
  var NAVBTN = { record: 'navRecord', assistant: 'navAssistant', archive: 'navArchive', me: 'navMe' };
  var TITLES = { record: '随手记录', assistant: 'AI 助理', archive: '档案库', me: '我的' };
  var currentRoute = 'record';

  function parseHash() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    var seg = h.split('/').filter(Boolean);
    if (!seg.length) return { page: 'record', parts: [] };
    var page = PAGES[seg[0]] ? seg[0] : 'record';
    return { page: page, parts: seg.slice(1) };
  }
  function go(hash) {
    if (location.hash === hash) route();
    else location.hash = hash;
  }
  function route() {
    if (!activeKey || $('app').classList.contains('hidden')) return;
    var r = parseHash();
    currentRoute = r.page;
    Object.keys(PAGES).forEach(function (k) {
      $(PAGES[k]).classList.toggle('hidden', k !== r.page);
      var b = $(NAVBTN[k]);
      if (k === r.page) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('subTitle').textContent = TITLES[r.page];
    if (r.page === 'record') loadRecent();
    if (r.page === 'archive') renderArchive(r.parts);
    if (r.page === 'me') renderMe(r.parts);
    window.scrollTo(0, 0);
  }

  // ---------------- 记一笔 ----------------
  var pendingDraftKey = 'lifeos_record_draft_v1';
  function saveDraft() {
    try { localStorage.setItem(pendingDraftKey, $('content').value); } catch (e) {}
  }
  function clearDraft() { try { localStorage.removeItem(pendingDraftKey); } catch (e) {} }

  // 本机待同步队列：提交不成功时绝不把内容丢掉，也不假装已保存。
  // 队列只在浏览器本机 localStorage 里；同步成功才出队；界面必须显式显示"待同步 N 条"。
  var offlineQueueKey = 'lifeos_offline_queue_v1';
  function readQueue() {
    try { var arr = JSON.parse(localStorage.getItem(offlineQueueKey) || '[]'); return Array.isArray(arr) ? arr : []; }
    catch (e) { return []; }
  }
  function writeQueue(arr) {
    try { localStorage.setItem(offlineQueueKey, JSON.stringify(arr || [])); } catch (e) {}
    updateQueueBadge();
  }
  function enqueueOffline(content, why) {
    var arr = readQueue();
    arr.push({ content: String(content), queued_at: new Date().toISOString(), why: String(why || '') });
    writeQueue(arr);
    return arr.length;
  }
  function updateQueueBadge() {
    var n = readQueue().length;
    var badge = $('queueBadge');
    if (!badge) return;
    badge.textContent = n ? ('本机待同步 ' + n + ' 条（还没进云端，不算已保存）') : '';
    badge.classList.toggle('hidden', !n);
    var s = $('syncQueueHint');
    if (s) s.textContent = n ? ('这 ' + n + ' 条还在本机，没有成为云端正式数据。联网后点"立即重试"，或在有密钥时自动补传。') : '本机没有待同步内容。';
  }
  var flushing = false;
  function flushQueue(done) {
    var arr = readQueue();
    if (flushing || !arr.length || !activeKey) { if (done) done({ sent: 0, left: arr.length }); updateQueueBadge(); return; }
    flushing = true;
    var sent = 0, failed = 0;
    var item = arr[0];
    api('/m/api/inbox', {
      method: 'POST',
      body: JSON.stringify({ content: item.content, created_at: item.queued_at || new Date().toISOString(), source_platform: 'offline-queue' })
    }).then(function (d) {
      if (d && d.inbox_id) { sent = 1; arr.shift(); writeQueue(arr); }
      else { failed = 1; }
    }).catch(function (e) { failed = 1; }).finally(function () {
      flushing = false;
      if (sent && readQueue().length) { setTimeout(function () { flushQueue(done); }, 400); }
      else { updateQueueBadge(); if (done) done({ sent: sent, failed: failed, left: readQueue().length }); }
    });
  }

  var recordSending = false;
  function send() {
    var content = $('content').value.trim();
    if (!content) { setMsg('writeMsg', '写点什么再保存。', 'err'); return; }
    if (recordSending) return;
    recordSending = true;
    $('send').disabled = true;
    setMsg('writeMsg', '', '');
    setSaveState('pulse', '正在提交到云端…');
    $('lastResult').classList.add('hidden');
    api('/m/api/inbox', {
      method: 'POST',
      body: JSON.stringify({ content: content, created_at: new Date().toISOString() })
    }).then(function (d) {
      // 是否保存成功以服务端返回的 inbox_id 为准，不能只靠前端提示。
      var saved = !!d.inbox_id;
      var box = $('lastResult');
      if (saved) {
        box.textContent = (d.duplicate ? '内容与上一条相同，云端没有重复记录。' : '原话已保存到云端。') +
          '\n编号：' + d.inbox_id +
          '\nAI 整理：' + (d.organize_state === 'waiting_model' ? '等服务端配置模型' : '稍后自动整理（每 10 分钟一小批）') +
          '\n需要确认：' + (d.needs_user_action ? '有，稍后可在待确认里处理' : '不需要——原话不用审批');
        box.className = 'result ok';
        box.classList.remove('hidden');
        setMsg('writeMsg', '已保存。想再看它就在档案库「我的原话」里。', 'ok');
        setSaveState('ok', '已保存至云端 · ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
        var row = el('div', 'row wraprow');
        var goIt = el('button', 'link', '看这条原话');
        goIt.type = 'button';
        goIt.addEventListener('click', function () { go('#/archive/raw/' + d.inbox_id); });
        row.appendChild(goIt);
        var goAll = el('button', 'link', '我的原话');
        goAll.type = 'button';
        goAll.addEventListener('click', function () { go('#/archive/raw'); });
        row.appendChild(goAll);
        box.appendChild(row);
        if ($('content').value.trim() === content) {
          $('content').value = '';
          clearDraft();
          count();
          setSaveState('ok', '已保存至云端；可以继续写下一笔');
        } else {
          setSaveState('ok', '上一条已保存；当前这段还在本机，未提交');
        }
        setTimeout(function () { if (!$('content').value.trim()) setSaveState('', '还没有内容'); }, 4200);
        loadRecent();
        try { $('content').focus(); } catch (e) {}
      } else {
        box.textContent = '服务端没有返回记录编号，因此不能算保存成功。原话已放进本机待同步队列。';
        box.className = 'result';
        box.classList.remove('hidden');
        var n1 = enqueueOffline(content, '服务端未确认');
        setMsg('writeMsg', '没有保存成功：内容在本机待同步队列（' + n1 + ' 条），联网后可自动补传。', 'err');
        setSaveState('err', '未保存到云端 · 本机待同步 ' + n1 + ' 条');
      }
    }).catch(function (e) {
      if (e.message !== 'unauthorized' && e.name !== 'AbortError') {
        var n2 = enqueueOffline(content, e.message);
        setMsg('writeMsg', '保存失败：' + e.message + '。内容已存入本机待同步队列（' + n2 + ' 条），不是已保存。', 'err');
        setSaveState('err', '未保存到云端 · 本机待同步 ' + n2 + ' 条');
      } else if (e.name === 'AbortError') {
        setMsg('writeMsg', '请求已取消；这条内容仍在本机草稿里，没有进入待同步队列。', 'err');
        setSaveState('', '内容在本机，尚未保存到云端');
      }
    }).finally(function () {
      recordSending = false;
      $('send').disabled = false;
      updateQueueBadge();
    });
  }

  function loadRecent() {
    if (!activeKey) return;
    setMsg('recentMsg', '', '');
    api('/m/api/sync/status').then(function (d) {
      var ul = $('recentList');
      ul.textContent = '';
      var rows = (d.records || []).slice(0, 5);
      if (!rows.length) { ul.appendChild(el('li', 'empty', '还没有记录。写一条试试。')); return; }
      rows.forEach(function (r) {
        var li = el('li');
        var b = el('button', 'item');
        b.type = 'button';
        var preview = String(r.excerpt || '').replace(/\s+/g, ' ').trim();
        b.appendChild(el('div', 't', preview ? (preview.slice(0, 70) + (preview.length > 70 ? '…' : '')) : r.inbox_id));
        var chips = el('div', 'chips');
        chips.appendChild(el('span', 'chip ' + (r.sync_state === 'saved' ? 'confirmed' : 'conflict'), r.sync_label || '已在云端'));
        chips.appendChild(el('span', 'chip ' + (r.organize_state === 'done' ? 'confirmed' : (r.organize_state === 'failed' ? 'conflict' : 'incomplete')), r.organize_label || '待整理'));
        if (r.confirm_state === 'awaiting_user') chips.appendChild(el('span', 'chip pending_review', r.confirm_label || 'AI 建议待你定夺'));
        b.appendChild(chips);
        b.appendChild(el('div', 'd', fmtTime(r.received_at) + ' · ' + (r.source_platform || '未知来源') + ' · ' + r.inbox_id));
        if (r.error) b.appendChild(el('div', 'd', '失败原因：' + r.error));
        b.addEventListener('click', function () { go('#/archive/raw/' + r.inbox_id); });
        li.appendChild(b);
        if (r.organize_state === 'failed' || r.organize_state === 'waiting_model') {
          var bt = el('button', 'link', r.organize_state === 'failed' ? '重新整理' : '重新排队整理');
          bt.type = 'button';
          bt.addEventListener('click', function (ev) {
            ev.stopPropagation();
            bt.disabled = true;
            api('/m/api/sync/retry', { method: 'POST', body: JSON.stringify({ inbox_id: r.inbox_id }) })
              .then(function () { setMsg('recentMsg', '已重新排队，等待云端整理。原话仍然在云端。', 'ok'); loadRecent(); })
              .catch(function (e2) { setMsg('recentMsg', '重试失败：' + e2.message, 'err'); bt.disabled = false; });
          });
          li.appendChild(bt);
        }
        ul.appendChild(li);
      });
      if ((d.counts && d.counts.awaiting_user) || (d.counts && d.counts.organize_failed)) {
        var li2 = el('li');
        var row = el('div', 'row wraprow');
        if (d.counts.awaiting_user) {
          var g1 = el('button', 'ghost', '有 ' + d.counts.awaiting_user + ' 条 AI 结果待你定夺');
          g1.type = 'button';
          g1.addEventListener('click', function () { go('#/archive/review'); });
          row.appendChild(g1);
        }
        li2.appendChild(row);
        ul.appendChild(li2);
      }
    }).catch(function (e) {
      if (e.message !== 'unauthorized') setMsg('recentMsg', '读取最近记录失败：' + e.message, 'err');
    });
  }

  // ---------------- AI 助理 ----------------
  var assistantHistory = [];
  var currentPlan = null;
  var LAYER_CN = { event: '事件', document: '文档', person: '人物', evidence: '证据', stat: '云端统计', place: '地点' };
  var lastAutoTop = -1;
  var userScrolled = false;
  var lastUserEl = null;
  var assistantBusy = false;
  var assistantAbort = null;
  var activeModelDisplay = '';
  var CHAT_KEY = 'lifeos_chat_v1';

  function chatAnchor(node) {
    var chat = $('assistantChat');
    if (!node || !chat) return;
    var cr = chat.getBoundingClientRect();
    var er = node.getBoundingClientRect();
    chat.scrollTop += (er.top - cr.top) - 6;
    lastAutoTop = chat.scrollTop;
  }
  function sourceLineNode(s, readMap, unreadMap) {
    var wrap = el('div', 'source');
    wrap.appendChild(el('div', 'src-name', (LAYER_CN[s.type] || s.type || '资料') + '｜' + (s.title || s.id || '未命名')));
    var bits = [];
    if (s.id) bits.push(s.id);
    if (s.date) bits.push(s.date);
    if (s.source_ref) bits.push('来源 ' + s.source_ref);
    if (s.source_path) bits.push(s.source_path);
    var r = s.id && readMap[s.id];
    var u = s.id && unreadMap[s.id];
    if (r) bits.push(r.truncated ? '已读正文 ' + r.chars + '/' + r.total + ' 字' : (r.chars ? '已读正文 ' + r.chars + ' 字' : '已读取'));
    if (u) bits.push('仅索引：' + u.why);
    if (bits.length) wrap.appendChild(el('div', 'src-meta', bits.join(' · ')));
    return wrap;
  }
  function addSection(item, title, body) {
    var det = el('details', 'sec');
    det.appendChild(el('summary', null, title));
    det.appendChild(el('div', 'sec-body', body));
    item.appendChild(det);
  }
  function chatToggleEmpty() {
    var chat = $('assistantChat'), empty = $('chatEmpty');
    if (!chat || !empty) return;
    empty.classList.toggle('hidden', chat.children.length > 0);
  }
  function copyText(text, btn) {
    var s = String(text || '');
    function done(ok) {
      if (!btn) return;
      btn.textContent = ok ? '已复制' : '复制失败';
      if (ok) btn.classList.add('ok');
      setTimeout(function () {
        btn.textContent = '复制';
        btn.classList.remove('ok');
      }, 1600);
    }
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = s;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, s.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        done(ok);
      } catch (e) { done(false); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () { done(true); }, fallback);
      return;
    }
    fallback();
  }
  function assistantActions(item, payload) {
    var row = el('div', 'msg-actions');
    var cp = el('button', null, '复制');
    cp.type = 'button';
    cp.addEventListener('click', function () { copyText(payload.rawText || payload.text, cp); });
    row.appendChild(cp);
    if (payload.question && payload.retry !== false) {
      var rt = el('button', null, '重试');
      rt.type = 'button';
      rt.addEventListener('click', function () {
        if (assistantBusy) { setAssistantStatus('上一条还在处理中，等它完成再重试。', 'warn', false); return; }
        assistantRetry(payload.question);
      });
      row.appendChild(rt);
    }
    item.appendChild(row);
  }
  function assistantAppend(role, payload) {
    var chat = $('assistantChat');
    var item = el('div', 'msg ' + (role === 'user' ? 'user' : 'assistant'));
    if (role === 'user') {
      item.appendChild(el('div', 'lead', (payload && payload.text) || ''));
      lastUserEl = item;
    } else {
      var lead = el('div', 'lead');
      if (payload && payload.restored) lead.textContent = maskSensitive(payload.text || '');
      else mdToNodes((payload && payload.text) || '', lead, { chat: true });
      item.appendChild(lead);
      if (payload && !payload.restored) {
        var readMap = {}, unreadMap = {};
        (payload.read_sources || []).forEach(function (x) { if (x && x.id) readMap[x.id] = x; });
        (payload.unreadable_sources || []).forEach(function (x) { if (x && x.id) unreadMap[x.id] = x; });
        if (payload.detail) addSection(item, '查看分析依据', payload.detail);
        if (payload.trace) addSection(item, '查看本次真实执行的操作（' + payload.trace.length + ' 项）', payload.trace);
        if (payload.actions) addSection(item, '本次改动档案的操作', payload.actions);
        if (payload.uncertainty) addSection(item, '查看不确定事项', payload.uncertainty);
        if (payload.next && payload.next.length) addSection(item, '查看建议', payload.next.join('\n'));
        if (payload.sources && payload.sources.length) {
          var det = el('details', 'sec');
          det.appendChild(el('summary', null, '查看资料来源与证据（' + payload.sources.length + ' 条）'));
          payload.sources.forEach(function (s) { det.appendChild(sourceLineNode(s, readMap, unreadMap)); });
          item.appendChild(det);
        }
        if (payload.meta) item.appendChild(el('div', 'meta', payload.meta));
        assistantActions(item, payload);
      } else if (payload && payload.restored) {
        assistantActions(item, { text: payload.text, rawText: payload.text, retry: false });
      }
    }
    chat.appendChild(item);
    while (chat.children.length > 30) chat.removeChild(chat.firstChild);
    chatToggleEmpty();
    if (payload && payload.restored) return;
    if (userScrolled) return;
    if (role === 'user') chatAnchor(item);
    else if (lastUserEl) chatAnchor(lastUserEl);
  }
  function fmtMoney(x) { return (Math.round(Number(x || 0) * 10000) / 10000).toFixed(4); }
  function assistantMeta(d) {
    var parts = [];
    parts.push('模式 ' + (assistantMode === 'deep' ? '深度' : '轻量'));
    if (d.model) {
      var mm = d.model.display || d.model.priced_as || d.model;
      parts.push(mm + (d.free || (d.cost && d.cost.basis === 'free') ? '（免费）' : (d.cost && d.cost.cny ? ('（本次 ¥' + fmtMoney(d.cost.cny) + '）') : '')));
    }
    if (d.confidence) parts.push('置信 ' + d.confidence);
    if (d.fell_back) parts.push('免费池不可用，已按规则兜底');
    if (d.fact_tier) {
      parts.push('档案依据 ' + ({ confirmed: '已确认事实', pending: '待确认', evidence_only: '证据支持（推算）', text_only: '仅正文线索', not_found: '本次未检索到' }[d.fact_tier] || d.fact_tier));
    }
    if (d.cost && d.cost.basis === 'estimated') parts.push('费用为估算');
    return parts.join(' · ');
  }
  function answerPayload(d) {
    var trace = (d.tool_trace || []).map(function (t) {
      return (t.ok ? '✓ ' : '✗ ') + t.tool + '（' + (t.took_ms || 0) + 'ms）' +
        (t.ok ? '' : ('　' + (t.code || 'failed') + (t.detail ? ('：' + t.detail) : '')));
    }).join('\n');
    var actions = (d.actions_done || []).join('\n') +
      (d.actions_claimed_but_not_done && d.actions_claimed_but_not_done.length
        ? ('\n模型提到但系统没有执行：' + d.actions_claimed_but_not_done.join('、')) : '');
    return {
      text: d.answer || '本次未生成答案。',
      rawText: d.answer || '',
      question: d.__question || '',
      detail: d.detail || '',
      uncertainty: d.uncertainty || '',
      next: d.recommended_next || [],
      sources: d.sources || [],
      read_sources: d.read_sources || [],
      unreadable_sources: d.unreadable_sources || [],
      trace: d.level === 'L1' ? '' : trace,
      actions: actions,
      meta: assistantMeta(d)
    };
  }
  function pushHistory(role, text) {
    var ul = $('assistantHistory');
    var li = el('li');
    li.appendChild(el('div', 'd', (role === 'user' ? '问：' : '答：') + String(text).slice(0, 300)));
    ul.insertBefore(li, ul.firstChild);
    while (ul.children.length > 12) ul.removeChild(ul.lastChild);
  }
  function persistChat() {
    try { localStorage.setItem(CHAT_KEY, JSON.stringify(assistantHistory.slice(-12))); } catch (e) {}
  }
  function restoreChat() {
    var arr = lsGet(CHAT_KEY);
    if (!Array.isArray(arr) || !arr.length) return;
    var tail = arr.slice(-8);
    arr.slice(-8).forEach(function (m) {
      if (!m || !m.content) return;
      if (m.role === 'user') assistantAppend('user', { text: m.content });
      else assistantAppend('assistant', { text: m.content, restored: true, retry: false });
    });
    assistantHistory = arr.slice(-8).map(function (m) { return { role: m.role, content: m.content }; });
    setAssistantStatus('已恢复上次在本机留下的 ' + tail.length + ' 条对话；证据展开需要重新提问。', '', false);
  }
  function assistantRetry(q) {
    if (!q) return;
    var chat = $('assistantChat');
    var last = chat.lastElementChild;
    if (last && last.className.indexOf('assistant') >= 0) chat.removeChild(last);
    if (assistantHistory.length && assistantHistory[assistantHistory.length - 1].role === 'assistant') assistantHistory.pop();
    assistantSend(false, q, { noUserBubble: true });
  }
  function setAssistantStatus(text, kind, active) {
    var box = $('assistantStatus');
    if (!box) return;
    box.textContent = '';
    if (!text) return;
    box.appendChild(el('span', 'dot' + (kind ? ' ' + kind : '') + (active ? ' pulse' : '')));
    box.appendChild(el('span', null, text));
  }
  function setAssistantBusy(on, text, kind) {
    assistantBusy = !!on;
    $('assistantSend').disabled = !!on;
    $('assistantStop').classList.toggle('hidden', !on);
    if (text !== undefined) setAssistantStatus(text, kind || '', !!on);
  }
  function assistantStop() {
    if (!assistantAbort) return;
    setAssistantStatus('正在停止等待…', 'warn', false);
    try { assistantAbort.abort(); } catch (e) {}
  }
  function loadAssistantInfo() {
    api('/m/api/assistant/config').then(function (d) {
      var name = $('assistantModelName');
      var chip = $('assistantModelChip');
      var dot = $('assistantModelDot');
      if (!name || !chip) return;
      activeModelDisplay = d.model_display || d.model_requested || '未识别模型';
      dot.className = 'dot ' + (d.model_known ? 'ok' : 'warn');
      chip.title = '轻量优先免费池；深度使用 ' + activeModelDisplay +
        '；价格时段：' + (d.peak ? '高峰' : '非高峰') + '。点开模型与服务。';
      setMode(assistantMode);
    }).catch(function () {
      var name = $('assistantModelName');
      if (name) name.textContent = '模型信息读取失败';
    });
    api('/m/api/assistant/history?limit=8').then(function (d) {
      var box = $('assistantServerHistory');
      if (!box) return;
      box.textContent = '';
      var items = d.items || [];
      if (!items.length) { box.appendChild(el('p', 'quiet', '云端还没有助理任务记录。')); return; }
      box.appendChild(el('h3', null, '云端任务记录（只读）'));
      var ul = el('ul', 'list');
      items.forEach(function (x) {
        var li = el('li');
        li.appendChild(el('div', 'd', (x.result_summary || '（无摘要）').slice(0, 120)));
        li.appendChild(el('div', 'id', (x.created_at || '') + ' · ' + (x.status || '') + ' · ' + (x.model || '') +
          (x.cost_cny != null ? (' · ¥' + Number(x.cost_cny).toFixed(4)) : '')));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      box.appendChild(el('p', 'quiet', '这里只显示服务端保存的任务摘要；完整回答在本机对话里，清空后不会影响云端任务记录。'));
    }).catch(function () {
      var box = $('assistantServerHistory');
      if (box) box.textContent = '云端任务记录读取失败（不影响本机对话）。';
    });
  }
  function clearChat() {
    if (!window.confirm('清空这台设备上的对话记录？云端任务记录不会被删除。')) return;
    try { localStorage.removeItem(CHAT_KEY); } catch (e) {}
    assistantHistory = [];
    $('assistantChat').textContent = '';
    $('assistantHistory').textContent = '';
    lastUserEl = null;
    chatToggleEmpty();
    setAssistantStatus('本机对话已清空。', '', false);
  }
  function assistantSend(authorized, presetQ, opts) {
    opts = opts || {};
    if (currentPlan) { setMsg('assistantMsg', '请先确认执行或取消当前任务计划。', 'err'); return; }
    if (assistantBusy) return;
    var q = String(presetQ || $('assistantInput').value || '').trim();
    if (!q) { setMsg('assistantMsg', '请输入问题。', 'err'); return; }
    setMsg('assistantMsg', '', '');
    userScrolled = false;
    if (opts.noUserBubble) {
      var users = $('assistantChat').querySelectorAll('.msg.user');
      lastUserEl = users.length ? users[users.length - 1] : null;
    } else {
      assistantHistory.push({ role: 'user', content: q });
      assistantAppend('user', { text: q });
      pushHistory('user', q);
    }
    $('assistantInput').value = '';
    count();
    try { localStorage.setItem('lifeos_last_question_v1', JSON.stringify({ q: q, mode: assistantMode })); } catch (e) {}
    assistantAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    setAssistantBusy(true, '已发送，等待服务端处理…');
    api('/m/api/assistant/chat', {
      method: 'POST',
      signal: assistantAbort ? assistantAbort.signal : undefined,
      body: JSON.stringify({
        question: q, history: assistantHistory.slice(-6), mode: assistantMode, authorized: authorized === true
      })
    }).then(function (d) {
      if (d.needs_confirmation) {
        setAssistantBusy(false);
        renderPlan(d);
        setAssistantStatus(d.escalation_reason ? ('需要更多调用：' + d.escalation_reason) : '请核对计划与预算；确认后才会调用模型。', 'warn', false);
      } else if (d.ok === false) {
        var em = d.user_message || ('模型调用失败：' + (d.code || '未知原因'));
        assistantAppend('assistant', { text: em, retry: false });
        setAssistantBusy(false);
        setAssistantStatus(d.user_message || ('调用失败：' + (d.code || '未知')), 'err', false);
        $('assistantInput').value = q;
      } else {
        d.__question = q;
        var text = d.answer || '本次未生成答案。';
        assistantAppend('assistant', answerPayload(d));
        assistantHistory.push({ role: 'assistant', content: text, q: q });
        persistChat();
        pushHistory('assistant', text);
        setAssistantBusy(false);
        if ((d.actions_done || []).length) setAssistantStatus('已真实执行：' + d.actions_done.join('、'), 'ok', false);
        else if (d.needs_authorization) setAssistantStatus('这一步需要你的授权才会改动档案。', 'warn', false);
        else setAssistantStatus('回答已生成；真实依据与执行记录见气泡下方。', 'ok', false);
      }
    }).catch(function (e) {
      if (e && e.name === 'AbortError') {
        setAssistantBusy(false);
        setAssistantStatus('已停止等待。服务端可能仍会完成这次请求并计费。', 'warn', false);
        $('assistantInput').value = q;
      } else if (e.message !== 'unauthorized') {
        setAssistantBusy(false);
        setAssistantStatus('请求失败：' + e.message + '。问题已放回输入框，可直接重试。', 'err', false);
        $('assistantInput').value = q;
      }
    }).finally(function () {
      assistantAbort = null;
      setAssistantBusy(false);
    });
  }
  function renderPlan(d) {
    if (d.kind === 'deep_tools' || d.tools_planned) {
      var est2 = d.estimate || {};
      var lines2 = [
        '任务：' + d.question,
        '模式：深度（通用助理）',
        '计划执行的操作：' + (d.tools_planned || []).map(function (t) { return t.name; }).join('、'),
        '费用：预计 ¥' + fmtMoney(est2.cny) + '（付费模型，无免费通道可用）',
        '说明：' + (d.note || '')
      ];
      $('assistantPlanText').textContent = lines2.join('\n');
      $('assistantBudget').value = d.budget_default_cny || 0.05;
      $('assistantPlan').classList.remove('hidden');
      currentPlan = d;
      try { $('assistantPlan').scrollIntoView({ block: 'nearest' }); } catch (e) {}
      return;
    }
    var est = d.estimate || {};
    var model = d.model || {};
    var lines = [
      '任务：' + d.question,
      '范围：' + ((d.data_scope || []).join('、') || '云端档案') + '（只读分析，不会修改档案）',
      '模型：' + (est.model_display || model.display || '当前配置模型') + (est.peak ? '（高峰时段）' : '（非高峰时段）'),
      '预计调用：' + (est.calls || 0) + ' 次',
      '预计费用：¥' + fmtMoney(est.cny_low) + '–¥' + fmtMoney(est.cny_high) + '（估算，不是实际扣费）',
      '预算上限：默认 ¥' + fmtMoney(d.budget_default_cny) + '，可调 ' + fmtMoney(d.budget_min_cny) + '–¥' + fmtMoney(d.budget_max_cny),
      '说明：' + (est.note || '确认后才会真正调用；达到预算会停止新的调用。')
    ];
    $('assistantPlanText').textContent = lines.join('\n');
    $('assistantBudget').value = d.budget_default_cny;
    $('assistantBudget').min = d.budget_min_cny;
    $('assistantBudget').max = d.budget_max_cny;
    $('assistantPlan').classList.remove('hidden');
    currentPlan = d;
    try { $('assistantPlan').scrollIntoView({ block: 'nearest' }); } catch (e) { $('assistantPlan').scrollIntoView(); }
  }
  function assistantConfirm() {
    if (!currentPlan) return;
    var p = currentPlan;
    if (p.kind === 'deep_tools' || (p.task_type === undefined && p.tools_planned)) {
      // 深度模式的付费确认：重新发一次带 authorized 的消息，才真正调用付费模型。
      $('assistantConfirm').disabled = true;
      var q = p.question;
      $('assistantPlan').classList.add('hidden');
      currentPlan = null;
      setAssistantBusy(true, '已授权，正在执行付费任务…');
      api('/m/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ question: q, history: assistantHistory.slice(-6), mode: 'deep', authorized: true })
      }).then(function (d) {
        d.__question = q;
        var text = d.answer || d.user_message || '本次未生成答案。';
        assistantAppend('assistant', d.ok === false ? { text: text, retry: false } : answerPayload(d));
        assistantHistory.push({ role: 'assistant', content: text, q: q });
        persistChat();
        pushHistory('assistant', text);
        setAssistantBusy(false);
        setAssistantStatus(d.ok === false ? ('仍未成功：' + (d.code || '')) : '完成；实际费用与执行记录见气泡下方。', d.ok === false ? 'err' : 'ok', false);
      }).catch(function (e) {
        setAssistantBusy(false);
        if (e.message !== 'unauthorized') setAssistantStatus('执行失败：' + e.message, 'err', false);
      }).finally(function () { $('assistantSend').disabled = false; });
      return;
    }
    var budget = parseFloat($('assistantBudget').value);
    if (!isFinite(budget) || budget < currentPlan.budget_min_cny || budget > currentPlan.budget_max_cny) {
      setAssistantStatus('预算需在 ' + currentPlan.budget_min_cny + '–' + currentPlan.budget_max_cny + ' CNY 之间。', 'err', false);
      return;
    }
    var planQ = currentPlan.question;
    $('assistantConfirm').disabled = true;
    $('assistantPlanCancel').disabled = true;
    setAssistantBusy(true, '执行中；达到预算会停止新的模型调用…');
    api('/m/api/assistant/execute', {
      method: 'POST',
      body: JSON.stringify({ plan_id: currentPlan.plan_id, budget_cny: budget, confirm: true })
    }).then(function (d) {
      d.__question = planQ;
      var text = d.answer || (d.canceled ? '任务已取消。' :
        d.stopped_reason === 'budget' ? '预算不足，已停止新的模型调用；已完成部分见上方。' : '本次未生成答案。');
      assistantAppend('assistant', answerPayload(d));
      assistantHistory.push({ role: 'assistant', content: text, q: planQ });
      persistChat();
      pushHistory('assistant', text);
      setAssistantBusy(false);
      if (d.status === 'completed') setAssistantStatus('完成；实际费用见气泡下方。', 'ok', false);
      else setAssistantStatus('状态：' + (d.status || 'partial') + (d.stopped_reason ? ('；原因：' + d.stopped_reason) : '') + '。', 'err', false);
      $('assistantPlan').classList.add('hidden');
      currentPlan = null;
    }).catch(function (e) {
      setAssistantBusy(false);
      if (e.message !== 'unauthorized') setAssistantStatus('执行失败：' + e.message + '（计划仍在，可调整预算或取消）', 'err', false);
    }).finally(function () {
      $('assistantConfirm').disabled = false;
      $('assistantPlanCancel').disabled = false;
    });
  }
  function assistantCancelPlan() {
    if (!currentPlan) return;
    var pid = currentPlan.plan_id;
    setAssistantStatus('取消中…', '', true);
    api('/m/api/assistant/cancel', { method: 'POST', body: JSON.stringify({ plan_id: pid }) })
      .then(function () {
        $('assistantPlan').classList.add('hidden');
        currentPlan = null;
        setAssistantStatus('已取消；不会继续新的模型调用。', 'ok', false);
      })
      .catch(function (e) {
        if (e.message !== 'unauthorized') setAssistantStatus('取消失败：' + e.message, 'err', false);
      });
  }
  function setMode(m) {
    assistantMode = m;
    $('modeLight').classList.toggle('on', m === 'light');
    $('modeDeep').classList.toggle('on', m === 'deep');
    $('modeHint').textContent = m === 'deep'
      ? '深度：可拆解多步任务并调用工具。使用付费模型；点发送即表示同意本次调用，超出自动额度会先让你确认预算。'
      : '轻量：日常快问快答、简单事实、短总结。优先免费模型；涉及档案时先查结构化字段。';
    var sendBtn = $('assistantSend');
    if (sendBtn) sendBtn.textContent = m === 'deep' ? '发送 · 可能付费' : '发送';
    var nm = $('assistantModelName');
    if (nm) {
      if (m === 'deep') nm.textContent = activeModelDisplay ? ('深度 · ' + activeModelDisplay) : '深度 · 模型读取中…';
      else nm.textContent = '自动 · 免费池优先';
    }
    try { localStorage.setItem('lifeos_mode_v1', m); } catch (e) {}
  }


  // ---------------- 阅读状态与收藏（只存本机，不建第二套账号体系） ----------------
  var READ_KEY = 'lifeos_read_state_v1';
  var FAV_KEY = 'lifeos_favorites_v1';
  var POS_KEY = 'lifeos_read_pos_v1';
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function recentReads() { return lsGet(READ_KEY) || []; }
  function markRead(kind, id, title) {
    if (!id) return;
    var list = recentReads().filter(function (x) { return x.id !== id; });
    list.unshift({ kind: kind, id: id, title: String(title || id).slice(0, 60), at: new Date().toISOString() });
    lsSet(READ_KEY, list.slice(0, 30));
  }
  function favorites() { return lsGet(FAV_KEY) || []; }
  function isFav(id) { return favorites().some(function (x) { return x.id === id; }); }
  function toggleFav(kind, id, title) {
    if (!id) return false;
    var list = favorites();
    var hit = list.some(function (x) { return x.id === id; });
    if (hit) list = list.filter(function (x) { return x.id !== id; });
    else list.unshift({ kind: kind, id: id, title: String(title || id).slice(0, 60), at: new Date().toISOString() });
    lsSet(FAV_KEY, list.slice(0, 100));
    return !hit;
  }
  function savePos(id, offset, total) {
    var m = lsGet(POS_KEY) || {};
    if (offset >= total) { delete m[id]; } else { m[id] = { offset: offset, total: total, at: new Date().toISOString() }; }
    lsSet(POS_KEY, m);
  }
  function readPos(id) { var m = lsGet(POS_KEY) || {}; return m[id] || null; }

  // ---------------- 档案库：四层入口 + 阅读 + 搜索 + 待确认 ----------------
  var ARCH_TABS = [
    { key: 'raw', label: '我的原话' },
    { key: 'docs', label: '原始资料' },
    { key: 'clean', label: '清洗资料' },
    { key: 'analysis', label: '分析数据' },
    { key: 'review', label: '待确认' },
    { key: 'search', label: '搜索' }
  ];
  var CLEAN_TABS = [
    { key: 'timeline', label: '时间线' },
    { key: 'persons', label: '人物' },
    { key: 'places', label: '地点' },
    { key: 'evidence', label: '原始证据' },
    { key: 'conflicts', label: '冲突' }
  ];

  function crumb(parts) {
    var box = $('archiveCrumb');
    box.textContent = '';
    var back = el('button', null, '‹ 档案库');
    back.type = 'button';
    back.className = 'link';
    back.addEventListener('click', function () { go('#/archive'); });
    if (parts.length) box.appendChild(back);
    var box2 = $('archiveTabs');
    box2.textContent = '';
  }
  function tabBar(items, active, prefix) {
    var seg = el('div', 'seg');
    items.forEach(function (t) {
      var b = el('button', t.key === active ? 'on' : null, t.label);
      b.type = 'button';
      b.addEventListener('click', function () { go('#/' + (prefix || 'archive/') + t.key); });
      seg.appendChild(b);
    });
    return seg;
  }
  function emptyBox(txt) { return el('div', 'empty', txt); }
  function credChip(node) {
    var map = { raw: 'confirmed', confirmed: 'confirmed', organized: 'incomplete', ai_inferred: 'draft', to_verify: 'pending_review', conflict: 'conflict' };
    return el('span', 'chip ' + (map[node] || 'incomplete'), arguments.length > 1 ? arguments[1] : node);
  }
  function loading(body, txt) { body.textContent = ''; body.appendChild(emptyBox(txt || '读取中…')); }

  function renderArchive(parts) {
    var body = $('archiveBody');
    var top = parts[0] || '';
    crumb(parts);
    if (top !== 'document' && top !== 'event' && top !== 'person' && top !== 'evidence' && top !== 'raw') {
      body.textContent = '';
      body.appendChild(tabBar(ARCH_TABS, top === 'assets' ? 'docs' : (top === 'timeline' || top === 'persons' || top === 'places' || top === 'conflicts' ? 'clean' : top), null));
    } else {
      body.textContent = '';
    }
    if (!top) return archLayers(body);
    if (top === 'raw') return parts[1] ? archRawDetail(body, parts[1]) : archRawList(body);
    if (top === 'docs') return archDocs(body, 'raw');
    if (top === 'assets') return archDocs(body, 'assets');
    if (top === 'analysis') return archDocs(body, 'analysis');
    if (top === 'system') return archDocs(body, 'system');
    if (top === 'document') return parts[1] ? archReader(body, parts[1]) : archDocs(body, 'raw');
    if (top === 'clean') return archCleanHome(body);
    if (top === 'timeline') return archTimeline(body);
    if (top === 'persons') return parts[1] ? archPerson(body, parts[1]) : archPersonList(body);
    if (top === 'person') return parts[1] ? archPerson(body, parts[1]) : archPersonList(body);
    if (top === 'places') return archPlaces(body);
    if (top === 'evidence') return parts[1] ? archEvidence(body, parts[1]) : archEvidenceList(body);
    if (top === 'event') return parts[1] ? archEvent(body, parts[1]) : archTimeline(body);
    if (top === 'conflicts') return archConflicts(body);
    if (top === 'review') return archReview(body);
    if (top === 'search') {
      var iq = '';
      if (parts[1]) { try { iq = decodeURIComponent(parts[1]); } catch (e) { iq = parts[1]; } }
      return archSearch(body, iq);
    }
    if (top === 'recent') return archRecentView(body);
    if (top === 'favorites') return archFavoritesView(body);
    return archLayers(body);
  }

  function archLayers(body) {
    loading(body);
    api('/m/api/archive/layers').then(function (d) {
      body.textContent = '';
      var box = el('div');
      box.appendChild(el('h1', null, '档案库'));
      box.appendChild(el('p', 'hint', '先看你自己写过什么，再看原始资料、清洗结果与分析。'));
      var sbar = el('div', 'searchbar');
      var sa = el('input');
      sa.type = 'search';
      sa.placeholder = '直接问或搜：我什么时候上的大学？';
      var sb = el('button', 'ghost', '搜索');
      sb.type = 'button';
      sbar.appendChild(sa); sbar.appendChild(sb);
      box.appendChild(sbar);
      function doSearch() {
        var q = sa.value.trim();
        if (!q) { try { sa.focus(); } catch (e) {} return; }
        go('#/archive/search/' + encodeURIComponent(q));
      }
      sb.addEventListener('click', doSearch);
      sa.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
      var exq = el('div', 'chips examples');
      ['我今年多少岁？', '父母叫什么？', '我什么时候买的房？'].forEach(function (t) {
        var b = el('button', 'ex', t);
        b.type = 'button';
        b.addEventListener('click', function () { sa.value = t; doSearch(); });
        exq.appendChild(b);
      });
      box.appendChild(exq);
      (d.layers || []).forEach(function (L, i) {
        var key = L.key === 'raw-notes' ? 'raw' : (L.key === 'raw' ? 'docs' : (L.key === 'clean' ? 'clean' : 'analysis'));
        var b = el('button', 'rowbtn');
        b.type = 'button';
        b.appendChild(el('span', 'rb-t', (i + 1) + '. ' + L.label));
        b.appendChild(el('span', 'rb-n', String(L.count)));
        b.appendChild(el('span', 'rb-d', L.desc));
        b.addEventListener('click', function () { go('#/archive/' + key); });
        box.appendChild(b);
      });
      var quick = el('div', 'row wraprow');
      if (d.awaiting_user) {
        var rv = el('button', 'ghost', '待确认 ' + d.awaiting_user + ' 条');
        rv.type = 'button';
        rv.addEventListener('click', function () { go('#/archive/review'); });
        quick.appendChild(rv);
      }
      var rc = el('button', 'link', '最近新增');
      rc.type = 'button';
      rc.addEventListener('click', function () { go('#/archive/recent'); });
      quick.appendChild(rc);
      var fv = el('button', 'link', '我的收藏');
      fv.type = 'button';
      fv.addEventListener('click', function () { go('#/archive/favorites'); });
      quick.appendChild(fv);
      box.appendChild(quick);
      var pos = Object.keys(lsGet(POS_KEY) || {});
      if (pos.length) {
        var cont = el('div', 'note', '有 ' + pos.length + ' 份长文没读完，打开时会从你上次的位置继续。');
        box.appendChild(cont);
      }
      if (d.system_documents) {
        box.appendChild(el('p', 'note', '另有 ' + d.system_documents + ' 份系统运行/AI 报告，已归到「我的 → 系统文档」，不混在你的个人档案里。'));
      }
      body.appendChild(box);
    }).catch(function (e) {
      body.textContent = '';
      body.appendChild(emptyBox('读取失败：' + e.message));
    });
  }

  function archRawList(body) {
    loading(body);
    api('/m/api/archive/raw?limit=30').then(function (d) {
      body.textContent = '';
      var box = el('div');
      box.appendChild(el('h1', null, '我的原话'));
      box.appendChild(el('p', 'hint', '你亲手写的原文，按提交时间倒序；AI 整理与确认都不会改写这一层。'));
      var inp = el('input');
      inp.type = 'search';
      inp.placeholder = '在原话里搜索关键词';
      box.appendChild(inp);
      var ul = el('ul', 'list');
      box.appendChild(ul);
      function paint(rows) {
        ul.textContent = '';
        if (!rows.length) { ul.appendChild(el('li', 'empty', '没有匹配的原话。可以在「记一笔」里写一条。')); return; }
        rows.forEach(function (r) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', String(r.content || '').slice(0, 90) + (String(r.content || '').length > 90 ? '…' : '')));
          b.appendChild(el('div', 'd', (r.received_at || '') + ' · ' + (r.source_platform || '') + ' · ' + r.chars + ' 字'));
          var chips = el('div', 'chips');
          chips.appendChild(el('span', 'chip confirmed', '原话已保存'));
          if (r.needs_user_action) chips.appendChild(el('span', 'chip pending_review', 'AI 建议待你定夺'));
          if (r.user_action) chips.appendChild(el('span', 'chip incomplete', '已处理'));
          b.appendChild(chips);
          b.appendChild(el('div', 'id', r.inbox_id));
          b.addEventListener('click', function () { go('#/archive/raw/' + r.inbox_id); });
          li.appendChild(b);
          ul.appendChild(li);
        });
      }
      paint(d.items || []);
      box.appendChild(el('p', 'note', d.note || ''));
      body.appendChild(box);
      var t = null;
      inp.addEventListener('input', function () {
        clearTimeout(t);
        var q = inp.value.trim();
        t = setTimeout(function () {
          loading(ul, q ? '搜索中…' : '读取中…');
          api('/m/api/archive/raw?limit=30' + (q ? ('&keyword=' + encodeURIComponent(q)) : '')).then(function (r2) { paint(r2.items || []); })
            .catch(function () { ul.textContent = ''; ul.appendChild(el('li', 'empty', '搜索失败。')); });
        }, 350);
      });
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archRawDetail(body, id) {
    loading(body);
    api('/m/api/archive/raw/detail?id=' + encodeURIComponent(id)).then(function (d) {
      body.textContent = '';
      markRead('raw', d.raw.inbox_id, String(d.raw.content || '').slice(0, 40));
      var box = el('div');
      box.appendChild(el('h1', null, '我的原话'));
      box.appendChild(el('div', 'rawtext', d.raw.content));
      box.appendChild(el('p', 'note', '保存于 ' + (d.raw.received_at || '') + ' · 来源 ' + (d.raw.source_platform || '') + ' · ' + d.raw.chars + ' 字 · ' + (d.raw.raw_state_label || '原话已保存')));
      var fav = el('button', 'ghost', isFav(d.raw.inbox_id) ? '取消收藏' : '收藏这条原话');
      fav.type = 'button';
      fav.addEventListener('click', function () {
        toggleFav('raw', d.raw.inbox_id, String(d.raw.content || '').slice(0, 40));
        archRawDetail(body, id);
      });
      box.appendChild(fav);
      if (d.clean) {
        box.appendChild(el('h2', null, 'AI 整理结果（不覆盖原话）'));
        box.appendChild(el('div', 'meta', '分类 ' + (d.clean.ai_kind || '未定') + ' · 置信 ' + (d.clean.ai_confidence || '未填') +
          ' · 整理时间 ' + (d.clean.cleaned_at || '未整理') + '\n' + (d.clean.ai_reason || '')));
      }
      if (d.derived) {
        box.appendChild(el('h2', null, '由这段原话生成的档案记录'));
        var b2 = el('button', 'item');
        b2.type = 'button';
        b2.appendChild(el('div', 't', d.derived.title || d.derived.event_id));
        b2.appendChild(el('div', 'd', (d.derived.date || '日期待补') + ' · ' + (d.derived.cred_label || '')));
        b2.addEventListener('click', function () { go('#/archive/event/' + d.derived.event_id); });
        box.appendChild(b2);
      }
      if (d.user_action) {
        box.appendChild(el('h2', null, '你的处理'));
        box.appendChild(el('div', 'meta', ({ confirm: '已确认', reject: '已拒绝', revise_confirm: '已修改后确认' })[d.user_action.action] || d.user_action.action));
      }
      box.appendChild(el('p', 'note', d.note || ''));
      if (d.needs_user_action) {
        var go2 = el('button', 'primary', '去确认队列处理');
        go2.type = 'button';
        go2.style.marginTop = '10px';
        go2.addEventListener('click', function () { go('#/archive/review'); });
        box.appendChild(go2);
      }
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archDocs(body, layer) {
    body.textContent = '';
    var offset = 0, size = 20, q = '';
    var box = el('div');
    var titles = { raw: '原始资料 Raw', assets: '只有索引的原始文件', analysis: '分析数据', system: '系统文档（不属于个人档案）' };
    box.appendChild(el('h1', null, titles[layer] || '原始资料'));
    box.appendChild(el('p', 'hint', layer === 'analysis'
      ? '以下内容由 AI 基于原始资料归纳，标注来源与不确定项；点开可以看正文与出处。'
      : (layer === 'system'
        ? '部署、迁移、验收、运行报告放在这里，不与个人档案混排。'
        : (layer === 'assets'
          ? '这些条目在云端只有索引，原件在电脑本地库里。云端没有正文，因此页面不会编造内容。'
          : '导入的原始资料与整理稿；点开可读全文，长文分页。'))));
    var inp = el('input');
    inp.type = 'search';
    inp.placeholder = '按关键词搜索标题与正文';
    box.appendChild(inp);
    var tabs = el('div', 'seg');
    [['全部', 'raw'], ['只有索引', 'assets']].forEach(function (t) {
      if (layer === 'analysis' || layer === 'system') return;
      var b = el('button', t[0] === (layer === 'assets' ? '只有索引' : '全部') ? 'on' : null, t[1] === 'assets' ? '只有索引的原始文件' : '有正文的资料');
      b.type = 'button';
      b.addEventListener('click', function () { go('#/archive/' + t[0]); });
      tabs.appendChild(b);
    });
    if (tabs.children.length) box.appendChild(tabs);
    var ul = el('ul', 'list');
    box.appendChild(ul);
    var more = el('button', 'ghost', '加载更多');
    more.type = 'button';
    more.style.marginTop = '10px';
    box.appendChild(more);
    body.appendChild(box);

    function load(reset) {
      if (reset) { offset = 0; ul.textContent = ''; }
      loading(ul, '读取中…');
      api('/m/api/archive/documents?layer=' + layer + '&limit=' + size + '&offset=' + offset +
        (q ? ('&keyword=' + encodeURIComponent(q)) : '')).then(function (d) {
        if (reset) ul.textContent = '';
        box.querySelector('.doc-total') && box.querySelector('.doc-total').remove();
        box.insertBefore(el('div', 'hint doc-total', '共 ' + d.total + ' 条，已显示 ' + (d.offset + (d.count || 0)) + ' 条'), ul);
        (d.items || []).forEach(function (x) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', x.title || x.doc_id));
          b.appendChild(el('div', 'd', (x.category || '未分类') + ' · ' + (Number(x.body_included) === 1 ? ('正文 ' + (x.body_chars || 0) + ' 字') : '正文未导入') +
            (x.bytes ? (' · 原件 ' + Math.round(x.bytes / 1024) + ' KB') : '')));
          var chips = el('div', 'chips');
          chips.appendChild(credChip(x.cred_state, x.cred_label));
          chips.appendChild(el('span', 'chip unknown', x.doc_kind));
          b.appendChild(chips);
          b.appendChild(el('div', 'id', x.doc_id));
          b.addEventListener('click', function () { go('#/archive/document/' + x.doc_id); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        if (!(d.items || []).length && reset) ul.appendChild(el('li', 'empty', '这一层还没有内容。'));
        more.classList.toggle('hidden', (d.offset + (d.count || 0)) >= (d.total || 0));
      }).catch(function (e) {
        ul.textContent = '';
        ul.appendChild(el('li', 'empty', '读取失败：' + e.message));
      });
    }
    more.addEventListener('click', function () { offset += size; load(false); });
    var t = null;
    inp.addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () { q = inp.value.trim(); offset = 0; load(true); }, 400);
    });
    load(true);
  }

  // 全文阅读：分段加载 + 阅读进度 + 位置恢复 + 收藏
  function archReader(body, id) {
    loading(body);
    var pos = readPos(id);
    var start = pos && pos.offset ? pos.offset : 0;
    api('/m/api/archive/document?id=' + encodeURIComponent(id) + '&offset=' + start + '&max_chars=6000').then(function (d) {
      body.textContent = '';
      if (d.ok === false) { body.appendChild(emptyBox('打不开：' + (d.code || '未知错误'))); return; }
      markRead('document', d.doc_id, d.title);
      var box = el('div');
      box.appendChild(el('h1', null, d.title || d.doc_id));
      box.appendChild(el('div', 'hint', (d.category || '') + ' · ' + (d.cred_label || '') + (d.path ? (' · ' + d.path) : '')));
      if (!d.body_included) {
        box.appendChild(el('div', 'result', '正文未导入\n\n' + (d.note || '') + '\n\n原始文件位置：' + (d.where_is_original || d.path || '未登记')));
        body.appendChild(box);
        return;
      }
      if (start > 0) box.appendChild(el('p', 'note', '已从上次的阅读位置继续（第 ' + start + ' 字起）。'));
      var art = el('div', 'reader');
      art.appendChild(el('div', 'reader-body', d.body));
      box.appendChild(art);
      var pr = el('div', 'bar');
      var pi = el('i');
      pi.style.width = (d.progress || 0) + '%';
      pr.appendChild(pi);
      box.appendChild(pr);
      box.appendChild(el('div', 'hint', '已读 ' + (d.offset + (d.returned_chars || 0)) + ' / ' + d.body_chars_total + ' 字（' + (d.progress || 0) + '%）'));
      var row = el('div', 'row wraprow');
      if (d.has_more) {
        var nx = el('button', 'primary', '继续阅读');
        nx.type = 'button';
        nx.addEventListener('click', function () { savePos(d.doc_id, d.next_offset, d.body_chars_total); archReader(body, id); });
        row.appendChild(nx);
      } else if (pos && pos.offset) {
        var st = el('button', 'ghost', '从头读');
        st.type = 'button';
        st.addEventListener('click', function () { savePos(d.doc_id, 0, d.body_chars_total); archReader(body, id); });
        row.appendChild(st);
      }
      if (d.has_more) {
        var all = el('button', 'ghost', '一次读完');
        all.type = 'button';
        all.addEventListener('click', function () {
          api('/m/api/archive/document?id=' + encodeURIComponent(id) + '&all=1').then(function (d2) {
            var art2 = box.querySelector('.reader-body');
            if (art2) art2.textContent = d2.body;
            savePos(d2.doc_id, d2.body_chars_total, d2.body_chars_total);
            box.appendChild(el('p', 'note', '已显示全部正文；位置标记为读完。'));
          }).catch(function () { box.appendChild(el('p', 'msg err', '整篇加载失败。')); });
        });
        row.appendChild(all);
      } else {
        savePos(d.doc_id, 0, 0);
      }
      var fav = el('button', 'ghost', isFav(d.doc_id) ? '取消收藏' : '收藏');
      fav.type = 'button';
      fav.addEventListener('click', function () { toggleFav('document', d.doc_id, d.title); archReader(body, id); });
      row.appendChild(fav);
      box.appendChild(row);
      if (d.entity && d.entity.entity_id) {
        var jump = el('p', 'hint');
        var jb = el('button', 'link', '跳到相关档案记录 ' + d.entity.entity_id);
        jb.type = 'button';
        jb.addEventListener('click', function () {
          go('#/archive/' + (d.entity.entity_type === 'person' ? 'person/' : 'event/') + d.entity.entity_id);
        });
        jump.appendChild(jb);
        box.appendChild(jump);
      }
      if ((d.versions || []).length) {
        var det = el('details', 'sec');
        det.appendChild(el('summary', null, '版本历史（' + d.versions.length + '）'));
        var vv = '';
        (d.versions || []).forEach(function (v) {
          vv += 'v' + v.version + ' · ' + (v.change_type || '') + ' · ' + (v.created_at || '') + ' · ' + (v.changed_by || '') +
            (v.change_reason ? (' · ' + v.change_reason) : '') + '\n';
        });
        det.appendChild(el('div', 'sec-body', vv));
        box.appendChild(det);
      }
      box.appendChild(el('p', 'note', d.body_note || ''));
      body.appendChild(box);
      try { window.scrollTo(0, 0); } catch (e) {}
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archCleanHome(body) {
    body.appendChild(el('h1', null, '清洗资料 Clean'));
    body.appendChild(el('p', 'hint', '从原始资料整理出来的人物、事件、时间线、地点与证据；每条都能回到来源。'));
    body.appendChild(tabBar(CLEAN_TABS, 'timeline', 'archive/'));
    body.appendChild(el('div', 'note', '点上面任一类别开始浏览。'));
  }

  function archTimeline(body) {
    var state = { year: '', category: '', keyword: '', offset: 0 };
    var box = el('div');
    box.appendChild(el('h1', null, '人生时间线'));
    var filters = el('div', 'filter-grid');
    var yi = el('input');
    yi.type = 'search';
    yi.placeholder = '年份';
    yi.style.maxWidth = '110px';
    var ki = el('input');
    ki.type = 'search';
    ki.placeholder = '关键词，例如 考公';
    var ci = el('input');
    ci.type = 'search';
    ci.placeholder = '类别（可留空）';
    ci.className = 'span2';
    filters.appendChild(yi);
    filters.appendChild(ki);
    filters.appendChild(ci);
    box.appendChild(filters);
    box.appendChild(el('div', 'note', '时间不确定的事件排在最后，并标注待补；这里不编造日期。'));
    var ul = el('ul', 'list');
    box.appendChild(ul);
    var more = el('button', 'ghost', '加载更多');
    more.type = 'button';
    more.style.marginTop = '10px';
    box.appendChild(more);
    body.appendChild(box);
    function load(reset) {
      if (reset) { state.offset = 0; ul.textContent = ''; }
      loading(ul, '读取中…');
      api('/m/api/archive/list?kind=events&limit=25&offset=' + state.offset +
        '&year=' + encodeURIComponent(state.year) + '&category=' + encodeURIComponent(state.category) +
        '&keyword=' + encodeURIComponent(state.keyword)).then(function (d) {
        if (reset) ul.textContent = '';
        (d.events || []).forEach(function (e) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', dateLabel(e.date, e.date_precision) + '　' + e.title));
          b.appendChild(el('div', 'd', String(e.excerpt || '').slice(0, 120)));
          var chips = el('div', 'chips');
          chips.appendChild(credChip(e.cred_state, e.cred_label));
          b.appendChild(chips);
          b.appendChild(el('div', 'id', e.event_id + (e.source_ref ? (' · ' + e.source_ref) : '')));
          b.addEventListener('click', function () { go('#/archive/event/' + e.event_id); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        if (!(d.events || []).length && reset) ul.appendChild(el('li', 'empty', '这个条件下没有事件。'));
        state.offset += (d.count || 0);
        more.classList.toggle('hidden', state.offset >= (d.total || state.offset));
      }).catch(function (e) { ul.textContent = ''; ul.appendChild(el('li', 'empty', '读取失败：' + e.message)); });
    }
    var t = null;
    function deb(fn) { return function () { clearTimeout(t); t = setTimeout(fn, 400); }; }
    yi.addEventListener('input', deb(function () { state.year = yi.value.trim(); load(true); }));
    ki.addEventListener('input', deb(function () { state.keyword = ki.value.trim(); load(true); }));
    ci.addEventListener('input', deb(function () { state.category = ci.value.trim(); load(true); }));
    more.addEventListener('click', function () { load(false); });
    load(true);
  }

  function archEvent(body, id) {
    loading(body);
    api('/m/api/archive/event?id=' + encodeURIComponent(id)).then(function (d) {
      body.textContent = '';
      if (d.ok === false) { body.appendChild(emptyBox('找不到这条事件记录。')); return; }
      var e = d.event;
      markRead('event', e.event_id, e.title);
      var box = el('div');
      box.appendChild(el('h1', null, e.title || e.event_id));
      var chips = el('div', 'chips');
      chips.appendChild(credChip(e.cred_state, e.cred_label));
      if (e.date_precision && e.date_precision !== 'day') chips.appendChild(el('span', 'chip unknown', '时间精度 ' + e.date_precision));
      box.appendChild(chips);
      box.appendChild(el('div', 'meta', dateLabel(e.date, e.date_precision) + ' · ' + (e.category || '未分类') + ' · ' + (e.life_stage || '') +
        (e.provenance ? (' · 来源 ' + e.provenance) : '') + (e.confidence ? (' · 置信 ' + e.confidence) : '')));
      if (e.date_text_original) box.appendChild(el('div', 'hint', '原文时间写法：' + e.date_text_original));
      box.appendChild(el('h2', null, '档案记述'));
      box.appendChild(el('div', 'reader-body', e.notes || '（这条记录没有经过整理描述）'));
      if (e.status_note) box.appendChild(el('p', 'note', '状态说明：' + e.status_note));
      if ((d.people || []).length) {
        box.appendChild(el('h2', null, '相关人物'));
        var ulp = el('ul', 'list');
        d.people.forEach(function (p) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', p.canonical_name || p.per_id || '未登记姓名'));
          b.appendChild(el('div', 'd', (p.relation || '') + (p.role ? (' · 角色 ' + p.role) : '') + (p.source_ref ? (' · ' + p.source_ref) : '')));
          b.addEventListener('click', function () { if (p.per_id) go('#/archive/person/' + p.per_id); });
          li.appendChild(b);
          ulp.appendChild(li);
        });
        box.appendChild(ulp);
      }
      if ((d.places || []).length) {
        box.appendChild(el('h2', null, '地点'));
        box.appendChild(el('div', 'meta', d.places.map(function (x) { return x.name || x.plc_id; }).join('、')));
      }
      if ((d.evidence || []).length) {
        box.appendChild(el('h2', null, '证据'));
        var ule = el('ul', 'list');
        d.evidence.forEach(function (x) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', x.title));
          b.appendChild(el('div', 'd', (x.evidence_type || '') + ' · ' + (x.date || '') + ' · ' + (x.original_location || '')));
          b.addEventListener('click', function () { go('#/archive/evidence/' + x.evd_id); });
          li.appendChild(b);
          ule.appendChild(li);
        });
        box.appendChild(ule);
      }
      if ((d.conflicts || []).length) {
        box.appendChild(el('h2', null, '存在两个版本的记载'));
        d.conflicts.forEach(function (c) {
          var det = el('div', 'result');
          det.textContent = '旧：' + (c.previous_claim || '—') + '\n新：' + (c.current_claim || '—') +
            '\n状态：' + (c.resolution_status === 'open' ? '待你定夺' : '已由你处理');
          box.appendChild(det);
        });
      }
      if (d.raw_source) {
        box.appendChild(el('h2', null, '这段档案来自你的原话'));
        var rb = el('button', 'item');
        rb.type = 'button';
        rb.appendChild(el('div', 'd', String(d.raw_source.content || '').slice(0, 200)));
        rb.appendChild(el('div', 'id', d.raw_source.inbox_id));
        rb.addEventListener('click', function () { go('#/archive/raw/' + d.raw_source.inbox_id); });
        box.appendChild(rb);
      }
      var row = el('div', 'row wraprow');
      var fav = el('button', 'ghost', isFav(e.event_id) ? '取消收藏' : '收藏');
      fav.type = 'button';
      fav.addEventListener('click', function () { toggleFav('event', e.event_id, e.title); archEvent(body, id); });
      row.appendChild(fav);
      if (d.open_conflicts || (d.conflicts || []).some(function (c) { return c.resolution_status === 'open'; })) {
        var gv = el('button', 'ghost', '去确认队列定夺');
        gv.type = 'button';
        gv.addEventListener('click', function () { go('#/archive/review'); });
        row.appendChild(gv);
      }
      box.appendChild(row);
      box.appendChild(el('p', 'note', d.provenance_note || ''));
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archPersonList(body) {
    body.textContent = '';
    var box = el('div');
    box.appendChild(el('h1', null, '人物'));
    var inp = el('input');
    inp.type = 'search';
    inp.placeholder = '搜索姓名或关系';
    box.appendChild(inp);
    var ul = el('ul', 'list');
    box.appendChild(ul);
    body.appendChild(box);
    function load(q) {
      loading(ul, '读取中…');
      api('/m/api/archive/persons?limit=60' + (q ? ('&q=' + encodeURIComponent(q)) : '')).then(function (d) {
        ul.textContent = '';
        (d.persons || []).forEach(function (p) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', p.authoritative_name || p.canonical_name));
          b.appendChild(el('div', 'd', (p.relation || '关系未登记') + (p.event_count != null ? (' · 相关事件 ' + p.event_count) : '')));
          var chips = el('div', 'chips');
          chips.appendChild(credChip(p.cred_state, p.cred_label));
          b.appendChild(chips);
          b.appendChild(el('div', 'id', p.per_id));
          b.addEventListener('click', function () { go('#/archive/person/' + p.per_id); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        if (!(d.persons || []).length) ul.appendChild(el('li', 'empty', '没有匹配人物。'));
      }).catch(function (e) { ul.textContent = ''; ul.appendChild(el('li', 'empty', '读取失败：' + e.message)); });
    }
    load('');
    var t = null;
    inp.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { load(inp.value.trim()); }, 350); });
  }

  function archPerson(body, id) {
    loading(body);
    api('/m/api/archive/person?id=' + encodeURIComponent(id)).then(function (d) {
      body.textContent = '';
      if (d.ok === false) { body.appendChild(emptyBox('找不到这个人物记录。')); return; }
      var p = d.person;
      markRead('person', p.per_id, p.authoritative_name);
      var box = el('div');
      box.appendChild(el('h1', null, p.authoritative_name || p.canonical_name || id));
      var chips = el('div', 'chips');
      chips.appendChild(credChip(p.cred_state, p.cred_label));
      box.appendChild(chips);
      box.appendChild(el('div', 'meta', '关系：' + (p.relation || '未登记') + (p.first_seen ? (' · 首次出现 ' + p.first_seen) : '') +
        (p.provenance ? (' · 来源 ' + p.provenance) : '') + (p.confidence ? (' · 置信 ' + p.confidence) : '')));
      if (p.body_md) {
        box.appendChild(el('h2', null, '人物档案正文'));
        box.appendChild(el('div', 'reader-body', String(p.body_md).slice(0, 6000)));
      }
      if ((d.events || []).length) {
        box.appendChild(el('h2', null, '相关事件（' + d.events.length + '）'));
        var ul = el('ul', 'list');
        d.events.forEach(function (e) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', (e.date || '时间待补') + '　' + e.title));
          b.appendChild(el('div', 'd', (e.role ? ('角色 ' + e.role + ' · ') : '') + (e.cred_label || '')));
          b.addEventListener('click', function () { go('#/archive/event/' + e.event_id); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        box.appendChild(ul);
      }
      if ((d.related_documents || []).length) {
        box.appendChild(el('h2', null, '相关文档'));
        var ul2 = el('ul', 'list');
        d.related_documents.forEach(function (x) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', x.title));
          b.appendChild(el('div', 'd', (x.category || '') + ' · ' + (x.cred_label || '')));
          b.addEventListener('click', function () { go('#/archive/document/' + x.doc_id); });
          li.appendChild(b);
          ul2.appendChild(li);
        });
        box.appendChild(ul2);
      }
      if ((d.conflicts || []).length) {
        box.appendChild(el('h2', null, '冲突记载'));
        d.conflicts.forEach(function (c) {
          box.appendChild(el('div', 'result', '旧：' + (c.previous_claim || '—') + '\n新：' + (c.current_claim || '—')));
        });
      }
      box.appendChild(el('p', 'note', d.note || ''));
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archPlaces(body) {
    loading(body);
    api('/m/api/archive/list?kind=places&limit=100').then(function (d) {
      body.textContent = '';
      var box = el('div');
      box.appendChild(el('h1', null, '地点'));
      var ul = el('ul', 'list');
      (d.items || []).forEach(function (p) {
        var li = el('li');
        li.appendChild(el('div', 't', p.name || p.plc_id));
        li.appendChild(el('div', 'd', [p.place_type, p.location, p.period, p.current_status].filter(Boolean).join(' · ')));
        li.appendChild(el('div', 'id', p.plc_id));
        ul.appendChild(li);
      });
      if (!(d.items || []).length) ul.appendChild(el('li', 'empty', '还没有地点记录。'));
      box.appendChild(ul);
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archEvidenceList(body) {
    loading(body);
    api('/m/api/archive/list?kind=evidence&limit=60').then(function (d) {
      body.textContent = '';
      var box = el('div');
      box.appendChild(el('h1', null, '原始证据'));
      box.appendChild(el('p', 'hint', '证据条目带原件位置与校验值；从证据可以跳到由它整理出的事件。'));
      var ul = el('ul', 'list');
      (d.items || []).forEach(function (x) {
        var li = el('li');
        var b = el('button', 'item');
        b.type = 'button';
        b.appendChild(el('div', 't', x.title));
        b.appendChild(el('div', 'd', (x.evidence_type || '') + ' · ' + (x.date || '')));
        b.appendChild(el('div', 'id', x.evd_id));
        b.addEventListener('click', function () { go('#/archive/evidence/' + x.evd_id); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      if (!(d.items || []).length) ul.appendChild(el('li', 'empty', '还没有证据条目。'));
      box.appendChild(ul);
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archEvidence(body, id) {
    loading(body);
    api('/m/api/archive/evidence?id=' + encodeURIComponent(id)).then(function (d) {
      body.textContent = '';
      if (d.ok === false) { body.appendChild(emptyBox('找不到这条证据。')); return; }
      var x = d.evidence;
      var box = el('div');
      box.appendChild(el('h1', null, x.title));
      box.appendChild(el('div', 'meta', (x.evidence_type || '') + ' · ' + (x.date || '') + '\n原件位置：' + (x.original_location || '未登记') +
        '\n校验值：' + (x.sha256 || '未登记') + '\n备份级别：' + (x.backup_level || '未登记')));
      if (x.notes) box.appendChild(el('div', 'reader-body', String(x.notes).slice(0, 4000)));
      if ((d.derived_events || []).length) {
        box.appendChild(el('h2', null, '由这份证据整理出的事件'));
        var ul = el('ul', 'list');
        d.derived_events.forEach(function (e) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', (e.date || '时间待补') + '　' + e.title));
          b.appendChild(el('div', 'd', e.cred_label || ''));
          b.addEventListener('click', function () { go('#/archive/event/' + e.event_id); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        box.appendChild(ul);
      }
      box.appendChild(el('p', 'note', d.note || ''));
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archConflicts(body) {
    loading(body);
    api('/m/api/archive/conflicts?limit=100').then(function (d) {
      body.textContent = '';
      var box = el('div');
      box.appendChild(el('h1', null, '冲突记载'));
      box.appendChild(el('p', 'hint', '同一事实存在两个版本时两版并存，系统不自行裁定；可在待确认里逐条定夺。'));
      var ul = el('ul', 'list');
      (d.conflicts || []).forEach(function (c) {
        var li = el('li');
        li.appendChild(el('div', 't', c.entity_type + ' ' + c.entity_id));
        li.appendChild(el('div', 'd', '旧：' + (c.previous_claim || '—') + '\n新：' + (c.current_claim || '—')));
        li.appendChild(el('div', 'id', c.resolution_status === 'open' ? '待你定夺' : '已处理'));
        ul.appendChild(li);
      });
      if (!(d.conflicts || []).length) ul.appendChild(el('li', 'empty', '没有冲突记录。'));
      box.appendChild(ul);
      var gv = el('button', 'ghost', '去确认队列');
      gv.type = 'button';
      gv.addEventListener('click', function () { go('#/archive/review'); });
      box.appendChild(gv);
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  // ---------------- 待确认：确认 / 拒绝 / 修改后确认 ----------------
  function archReview(body) {
    loading(body);
    api('/m/api/review/list?limit=40').then(function (d) {
      body.textContent = '';
      var box = el('div');
      box.appendChild(el('h1', null, '待确认'));
      box.appendChild(el('p', 'hint', '这里只放 AI 加工结果与冲突。你的原话不在这个列表里——原话已经保存，不需要审批。'));
      var items = d.items || [];
      if (!items.length) {
        box.appendChild(emptyBox('没有需要你定夺的事项。'));
        body.appendChild(box);
        return;
      }
      box.appendChild(el('div', 'hint', '共 ' + items.length + ' 项（AI 草稿/建议 ' + (d.counts.inbox || 0) + '，冲突 ' + (d.counts.conflicts || 0) + '）'));
      items.forEach(function (it) { renderReviewItem(box, it, d); });
      box.appendChild(el('p', 'note', d.note || ''));
      body.appendChild(box);
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function renderReviewItem(box, it, listData) {
    var card = el('div', 'rv');
    card.appendChild(el('div', 'rv-h', it.item_type === 'conflict' ? '来源冲突' : (it.item_type === 'draft_event' ? 'AI 生成的事件草稿' : 'AI 建议')));
    if (it.raw_text) {
      card.appendChild(el('div', 'rv-raw', String(it.raw_text)));
      card.appendChild(el('div', 'id', '原话 ' + it.inbox_id + ' · ' + (it.received_at || '') + ' · ' + (it.raw_state_label || '')));
    }
    if (it.draft) {
      var f = el('div', 'rv-sug');
      f.appendChild(el('div', 'hint', 'AI 打算这样写入档案：'));
      f.appendChild(el('div', 'meta', '标题：' + (it.draft.title || '—') + '\n日期：' + (it.draft.date || '待补') +
        '（精度 ' + (it.draft.date_precision || 'unknown') + '）\n类别：' + (it.draft.category || '—') + '\n经过：' + (it.draft.notes || '—')));
      card.appendChild(f);
    }
    if (it.ai_kind || it.ai_reason) {
      card.appendChild(el('div', 'hint', 'AI 判断：' + (it.ai_kind || '') + (it.ai_confidence ? ('（置信 ' + it.ai_confidence + '）') : '') + '　' + (it.ai_reason || '')));
    }
    if (it.previous_claim || it.current_claim) {
      card.appendChild(el('div', 'rv-sug', '旧版本：' + (it.previous_claim || '—') + '\n新版本：' + (it.current_claim || '—')));
      card.appendChild(el('div', 'hint', it.explain || ''));
    }
    var row = el('div', 'row wraprow');
    var acts = it.actions_allowed || [];
    function act(action, label, extra) {
      if (acts.indexOf(action) < 0) return;
      var b = el('button', action === 'confirm' || action === 'revise_confirm' ? 'primary' : 'ghost', label);
      b.type = 'button';
      b.addEventListener('click', function () {
        b.disabled = true;
        var payload = Object.assign({ item_key: it.item_key, action: action }, extra || {});
        api('/m/api/review/decide', { method: 'POST', body: JSON.stringify(payload) }).then(function (r) {
          setMsg('reviewMsg', (r.result_label || '已处理') + '（' + (r.action || '') + '）', 'ok');
          archReview($('archiveBody'));
        }).catch(function (e) {
          b.disabled = false;
          setMsg('reviewMsg', '失败：' + e.message, 'err');
        });
      });
      row.appendChild(b);
    }
    act('confirm', '确认');
    act('reject', '拒绝');
    if (acts.indexOf('revise_confirm') >= 0) {
      var det = el('details', 'sec');
      det.appendChild(el('summary', null, '修改后确认'));
      var mk = function (ph, key) {
        var i = el('input');
        i.type = 'text';
        i.placeholder = ph;
        i.dataset.k = key;
        det.appendChild(i);
        return i;
      };
      var iTitle = mk('标题', 'title');
      var iDate = mk('日期 YYYY-MM-DD', 'date');
      var iNotes = el('textarea');
      iNotes.placeholder = '经过（可修改）';
      iNotes.style.minHeight = '84px';
      det.appendChild(iNotes);
      var okb = el('button', 'primary', '按修改内容确认');
      okb.type = 'button';
      okb.style.marginTop = '8px';
      okb.addEventListener('click', function () {
        var patch = {};
        if (iTitle.value.trim()) patch.title = iTitle.value.trim();
        if (iDate.value.trim()) patch.date = iDate.value.trim();
        if (iNotes.value.trim()) patch.notes = iNotes.value.trim();
        if (!Object.keys(patch).length) { setMsg('reviewMsg', '先改点什么再确认。', 'err'); return; }
        okb.disabled = true;
        api('/m/api/review/decide', { method: 'POST', body: JSON.stringify({ item_key: it.item_key, action: 'revise_confirm', patch: patch }) })
          .then(function (r) { setMsg('reviewMsg', r.result_label || '已修改并确认', 'ok'); archReview($('archiveBody')); })
          .catch(function (e) { okb.disabled = false; setMsg('reviewMsg', '失败：' + e.message, 'err'); });
      });
      det.appendChild(okb);
      card.appendChild(det);
    }
    if (it.item_type === 'conflict') {
      var chk = el('label', 'hint');
      var cb = el('input');
      cb.type = 'checkbox';
      cb.style.width = 'auto';
      chk.appendChild(cb);
      chk.appendChild(document.createTextNode(' 同时把选定版本写回事件日期'));
      card.appendChild(chk);
      var origAct = act;
      act('confirm', '以新版为准', { apply_to_entity: undefined });
    }
    if (it.draft && it.draft.event_id) {
      var jump = el('button', 'link', '查看这条草稿的档案详情');
      jump.type = 'button';
      jump.addEventListener('click', function () { go('#/archive/event/' + it.draft.event_id); });
      row.appendChild(jump);
    }
    card.appendChild(row);
    box.appendChild(card);
  }

  // ---------------- 全局搜索 ----------------
  function archSearch(body, initialQ) {
    var box = el('div');
    box.appendChild(el('h1', null, '搜索'));
    box.appendChild(el('p', 'hint', '可以直接用一句话问，例如「我什么时候上的大学」；系统会先查结构化字段，再列原始资料。'));
    var bar = el('div', 'searchbar');
    var inp = el('input');
    inp.type = 'search';
    inp.placeholder = '搜索人物、事件、年份，或直接问一个个人事实';
    var btn = el('button', 'ghost', '搜索');
    btn.type = 'button';
    bar.appendChild(inp);
    bar.appendChild(btn);
    box.appendChild(bar);
    var ex = el('div', 'chips examples');
    ['我今年多少岁？', '我什么时候上的大学？', '父母叫什么？', '我什么时候买的房？'].forEach(function (t) {
      var b = el('button', 'ex', t);
      b.type = 'button';
      b.addEventListener('click', function () { inp.value = t; run(); });
      ex.appendChild(b);
    });
    box.appendChild(ex);
    var out = el('div');
    box.appendChild(out);
    body.appendChild(box);
    var timer = null, seq = 0;

    function tierChip(t) {
      var map = {
        confirmed: ['confirmed', '已确认事实'],
        evidence: ['incomplete', '证据支持'],
        evidence_only: ['pending_review', '证据支持（含推算）'],
        pending: ['pending_review', '待确认'],
        text_only: ['unknown', '仅正文线索'],
        not_found: ['unknown', '本次未检索到'],
        error: ['conflict', '检索出错']
      };
      var m = map[t] || ['unknown', t || '未知'];
      return el('span', 'chip ' + m[0], m[1]);
    }
    function routeFor(table, id) {
      if (table === 'lifeos_evidence') return '#/archive/evidence/' + id;
      if (table === 'lifeos_document') return '#/archive/document/' + id;
      if (table === 'lifeos_person') return '#/archive/person/' + id;
      return '#/archive/event/' + id;
    }
    function paintAnswer(a) {
      if (!a || !a.statement) return;
      var card = el('div', 'answer');
      var h = el('div', 'a-h');
      h.appendChild(el('span', 'a-t', '档案里的直接回答'));
      h.appendChild(tierChip(a.tier));
      card.appendChild(h);
      var st = el('div', 'a-st');
      mdToNodes(a.statement, st, { chat: true });
      card.appendChild(st);
      if (a.conflict_note) card.appendChild(el('div', 'a-un', a.conflict_note));
      if (a.uncertainty) card.appendChild(el('div', 'a-un', a.uncertainty));
      if ((a.evidence || []).length) {
        var ul = el('ul', 'a-ev');
        a.evidence.forEach(function (e) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', e.title || e.id));
          b.appendChild(el('div', 'd', [dateLabel(e.date), e.id, e.provenance].filter(Boolean).join(' · ')));
          b.addEventListener('click', function () { go(routeFor(e.table, e.id)); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        card.appendChild(ul);
      }
      if ((a.next || []).length) card.appendChild(el('div', 'a-next', '下一步：' + a.next.join('；')));
      out.appendChild(card);
    }
    function run() {
      var q = inp.value.trim();
      clearTimeout(timer);
      if (!q) { out.textContent = ''; return; }
      var my = ++seq;
      out.textContent = '';
      out.appendChild(emptyBox('检索中…'));
      try { localStorage.setItem('lifeos_last_query_v1', JSON.stringify({ q: q, at: new Date().toISOString() })); } catch (e) {}
      api('/m/api/archive/search-all?q=' + encodeURIComponent(q)).then(function (d) {
        if (my !== seq) return;
        out.textContent = '';
        paintAnswer(d.answer);
        var found = 0;
        (d.groups || []).forEach(function (g) {
          if (!(g.items || []).length) return;
          found += g.items.length;
          out.appendChild(el('h2', null, g.label + '（' + g.items.length + '）'));
          out.appendChild(el('div', 'hint', g.note || ''));
          var ul = el('ul', 'list');
          g.items.forEach(function (x) {
            var li = el('li');
            var b = el('button', 'item');
            b.type = 'button';
            b.appendChild(el('div', 't', x.title || x.id));
            var meta = [dateLabel(x.date, x.date_precision), x.snippet].filter(Boolean).join(' · ');
            if (meta) b.appendChild(el('div', 'd', meta));
            var chips = el('div', 'chips');
            chips.appendChild(credChip(x.cred_state, x.cred_label));
            b.appendChild(chips);
            b.appendChild(el('div', 'id', x.id));
            b.addEventListener('click', function () { if (x.route) go(x.route); });
            li.appendChild(b);
            ul.appendChild(li);
          });
          out.appendChild(ul);
        });
        if (!found && !(d.answer && d.answer.statement)) {
          var box2 = el('div', 'empty');
          box2.textContent = '没有检索到能回答这条问题的记录。这可能只是「本次检索未命中」，也可能是资料还没进云端——不等于全库不存在。';
          var toAsk = el('button', 'ghost', '去 AI 助理用自然语言再问一次');
          toAsk.type = 'button';
          toAsk.addEventListener('click', function () { go('#/assistant'); });
          box2.appendChild(document.createElement('br'));
          box2.appendChild(toAsk);
          out.appendChild(box2);
        }
        if ((d.searched_terms || []).length && d.intent) {
          out.appendChild(el('p', 'note', '本次先按「' + d.searched_terms.join('、') + '」检索结构化字段；' + (d.took_ms ? ('用时 ' + d.took_ms + 'ms。') : '')));
        } else {
          out.appendChild(el('p', 'note', (d.note || '') + (d.took_ms ? (' 本次检索 ' + d.took_ms + 'ms') : '')));
        }
      }).catch(function (e) {
        if (my !== seq) return;
        out.textContent = '';
        out.appendChild(emptyBox('检索失败：' + e.message + '。可以稍后重试；这不代表档案里没有。'));
      });
    }
    inp.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 450); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(); } });
    btn.addEventListener('click', run);
    var last = lsGet('lifeos_last_query_v1');
    if (initialQ) {
      inp.value = initialQ;
      run();
    } else if (last && last.q) {
      var lr = el('button', 'link', '上次搜的是「' + last.q + '」，再看一次');
      lr.type = 'button';
      lr.addEventListener('click', function () { inp.value = last.q; run(); });
      box.insertBefore(lr, out);
    }
    try { inp.focus(); } catch (e) {}
  }

  function archRecentView(body) {
    body.textContent = '';
    var box = el('div');
    box.appendChild(el('h1', null, '最近新增与最近浏览'));
    var ul1 = el('ul', 'list');
    box.appendChild(el('h2', null, '我在本机读过'));
    box.appendChild(ul1);
    var list = recentReads();
    if (!list.length) ul1.appendChild(el('li', 'empty', '这台设备还没有阅读记录。'));
    list.forEach(function (x) {
      var li = el('li');
      var b = el('button', 'item');
      b.type = 'button';
      b.appendChild(el('div', 't', x.title));
      b.appendChild(el('div', 'd', (x.kind || '') + ' · ' + (x.at || '').slice(0, 16)));
      b.addEventListener('click', function () {
        go(x.kind === 'raw' ? ('#/archive/raw/' + x.id) : ('#/archive/' + (x.kind === 'event' ? 'event/' : (x.kind === 'person' ? 'person/' : 'document/')) + x.id));
      });
      li.appendChild(b);
      ul1.appendChild(li);
    });
    body.appendChild(box);
    api('/m/api/archive/recent?days=30&limit=20').then(function (d) {
      box.appendChild(el('h2', null, '云端最近新增（30 天）'));
      var g = el('div');
      var mkList = function (rows, kind, label) {
        if (!rows.length) return;
        g.appendChild(el('h3', null, label));
        var ul = el('ul', 'list');
        rows.forEach(function (x) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', x.title || x.excerpt || x.event_id || x.doc_id));
          b.appendChild(el('div', 'd', (x.date || x.received_at || x.updated_at || '') + (x.cred_label ? (' · ' + x.cred_label) : '')));
          b.addEventListener('click', function () { go('#/archive/' + kind + '/' + (x.event_id || x.doc_id || x.inbox_id)); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        g.appendChild(ul);
      };
      mkList(d.raw_notes || [], 'raw', '原话');
      mkList(d.events || [], 'event', '事件');
      mkList(d.documents || [], 'document', '文档');
      box.appendChild(g);
      box.appendChild(el('p', 'note', d.note || ''));
    }).catch(function () { box.appendChild(el('p', 'note', '云端最近新增读取失败。')); });
  }

  function archFavoritesView(body) {
    var box = el('div');
    box.appendChild(el('h1', null, '我的收藏'));
    var list = favorites();
    if (!list.length) box.appendChild(emptyBox('还没有收藏。在任意详情页点「收藏」就会存在这台设备上。'));
    var ul = el('ul', 'list');
    list.forEach(function (x) {
      var li = el('li');
      var row = el('div', 'row');
      var b = el('button', 'item');
      b.type = 'button';
      b.appendChild(el('div', 't', x.title));
      b.appendChild(el('div', 'd', (x.kind || '') + ' · ' + (x.at || '').slice(0, 16)));
      b.addEventListener('click', function () {
        go(x.kind === 'raw' ? ('#/archive/raw/' + x.id) : ('#/archive/' + (x.kind === 'event' ? 'event/' : (x.kind === 'person' ? 'person/' : 'document/')) + x.id));
      });
      row.appendChild(b);
      var rm = el('button', 'link', '移除');
      rm.type = 'button';
      rm.addEventListener('click', function () { toggleFav(x.kind, x.id, x.title); archFavoritesView(body); });
      row.appendChild(rm);
      li.appendChild(row);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    body.appendChild(box);
  }

  // ---------------- 我的：极简 ----------------
  function statePill(state) {
    var m = { ok: 'pill ok', attention: 'pill', bad: 'pill err' };
    return m[state] || 'pill';
  }

  // ---------------- 使用手册（与 docs/manual 的 Markdown 同源） ----------------
  var manualCache = null, manualHighlight = '';
  function loadManual(done, fail) {
    if (manualCache) return done(manualCache);
    api('/m/api/manual').then(function (d) { manualCache = d; done(d); }, fail);
  }

  // 极简 Markdown 行内渲染：**加粗**、反引号代码、http(s) 链接；只建节点不拼 HTML。
  // 这里刻意不写反引号字符本身——整份页面在模板字符串里，反引号会截断它。
  function inlineInto(node, text) {
    var BT = String.fromCharCode(96);
    var s = String(text), i = 0;
    function put(t) { if (t) node.appendChild(document.createTextNode(maskSensitive(t))); }
    while (i < s.length) {
      var star = s.indexOf('**', i);
      var tick = s.indexOf(BT, i);
      var lb = s.indexOf('[', i);
      var at = -1, kind = '';
      [[star, 'b'], [tick, 'c'], [lb, 'l']].forEach(function (x) {
        if (x[0] >= 0 && (at < 0 || x[0] < at)) { at = x[0]; kind = x[1]; }
      });
      if (at < 0) { put(s.slice(i)); break; }
      if (at > i) put(s.slice(i, at));
      if (kind === 'b') {
        var closeB = s.indexOf('**', at + 2);
        if (closeB < 0) { put('**'); i = at + 2; continue; }
        node.appendChild(el('b', null, s.slice(at + 2, closeB)));
        i = closeB + 2;
      } else if (kind === 'c') {
        var closeC = s.indexOf(BT, at + 1);
        if (closeC < 0) { put(BT); i = at + 1; continue; }
        node.appendChild(el('code', null, s.slice(at + 1, closeC)));
        i = closeC + 1;
      } else {
        var m = s.slice(at).match(/^\[([^\]]{1,80})\]\((https?:\/\/[^\s)]{1,300})\)/);
        if (!m) { put('['); i = at + 1; continue; }
        var a = el('a', null, m[1]);
        a.href = m[2];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.style.color = 'var(--ink)';
        a.style.textDecoration = 'underline';
        node.appendChild(a);
        i = at + m[0].length;
      }
    }
    return node;
  }

  function mdToNodes(md, host, opt) {
    opt = opt || {};
    var BT = String.fromCharCode(96);
    var FENCE = new RegExp('^' + BT + '{3,}\\s*([A-Za-z0-9_+.-]*)\\s*$');
    var lines = String(md || '').split(/\r?\n/);
    var list = null, para = [], inCode = false, codeBuf = [], tableBuf = [];
    function flushPara() {
      if (!para.length) return;
      host.appendChild(inlineInto(el('p', null, ''), para.join(opt.chat ? '\n' : ' ')));
      para = [];
    }
    function flushList() { if (list && list.childNodes.length) host.appendChild(list); list = null; }
    function flushTable() {
      if (!tableBuf.length) return;
      var rows = tableBuf.map(function (r) {
        return r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(function (c) { return c.trim(); });
      });
      tableBuf = [];
      if (rows.length > 1 && rows[1].every(function (c) { return /^:?-{2,}:?$/.test(c); })) rows.splice(1, 1);
      var wrap = el('div', 'tbl');
      var t = el('table');
      rows.forEach(function (cells, ri) {
        var tr = el('tr');
        cells.forEach(function (c) {
          var cell = el(ri === 0 ? 'th' : 'td', null, '');
          inlineInto(cell, c);
          tr.appendChild(cell);
        });
        t.appendChild(tr);
      });
      wrap.appendChild(t);
      host.appendChild(wrap);
    }
    function flushAll() { flushPara(); flushList(); flushTable(); }
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, '');
      if (inCode) {
        if (FENCE.test(line)) {
          var pre = el('pre', 'code');
          pre.appendChild(document.createTextNode(codeBuf.join('\n')));
          host.appendChild(pre);
          inCode = false; codeBuf = [];
        } else codeBuf.push(raw);
        return;
      }
      var fm = line.match(FENCE);
      if (fm) { flushAll(); inCode = true; codeBuf = []; return; }
      if (!line.trim()) { flushAll(); return; }
      var h = line.match(/^(#{1,5})\s+(.+)$/);
      if (h) { flushAll(); var lv = Math.min(h[1].length + 1, 5); host.appendChild(el('h' + lv, 'md-h', h[2])); return; }
      if (/^---+$/.test(line.trim())) { flushAll(); host.appendChild(el('div', 'md-rule', '')); return; }
      var li = line.match(/^\s*[-*]\s+(.+)$/);
      if (li) { flushPara(); flushTable(); if (!list || list.tagName !== 'UL') { flushList(); list = el('ul', 'md-list'); host.appendChild(list); } list.appendChild(inlineInto(el('li', null, ''), li[1])); return; }
      var ol = line.match(/^\s*(\d+)[.、]\s+(.+)$/);
      if (ol) { flushPara(); flushTable(); if (!list || list.tagName !== 'OL') { flushList(); list = el('ol', 'md-list'); host.appendChild(list); } list.appendChild(inlineInto(el('li', null, ''), ol[2])); return; }
      if (/^\s*\|/.test(line)) { flushPara(); flushList(); tableBuf.push(line); return; }
      var q = line.match(/^\s*>\s?(.+)$/);
      if (q) { flushAll(); host.appendChild(inlineInto(el('p', 'md-quote', ''), q[1])); return; }
      flushTable();
      if (opt.chat) { flushPara(); flushList(); host.appendChild(inlineInto(el('p', null, ''), line.trim())); }
      else para.push(line.trim());
    });
    if (inCode && codeBuf.length) {
      var pre2 = el('pre', 'code');
      pre2.appendChild(document.createTextNode(codeBuf.join('\n')));
      host.appendChild(pre2);
    }
    flushAll();
    return host;
  }

  function renderManual(chKey) {
    var box = $('meBody');
    box.textContent = '';
    loading(box, '手册读取中…');
    loadManual(function (m) {
      box.textContent = '';
      var wrap = el('div');
      // 顶部：版本与更新时间（任务要求）；页面标题由 panelMe 的 h1 承担，不再重复一个 h1
      var head = el('div');
      head.appendChild(el('div', 'hint', '版本 ' + (m.version || '—') + '　更新时间 ' + (m.updated || '—') +
        '　共 ' + (m.chapters || []).length + ' 章　来源：' + (m.source || 'docs/manual')));
      wrap.appendChild(head);

      // 搜索：在本机已加载的手册正文里按关键词找章节
      var search = el('div', 'searchbar');
      var inp = el('input', 'input');
      inp.type = 'search';
      inp.placeholder = '在手册里搜索，例如：待确认';
      var btn = el('button', 'ghost', '搜索');
      btn.type = 'button';
      search.appendChild(inp); search.appendChild(btn);
      var hits = el('div');
      wrap.appendChild(search);
      wrap.appendChild(hits);
      function doSearch() {
        hits.textContent = '';
        var q = inp.value.trim();
        if (!q) return;
        var found = [];
        (m.chapters || []).forEach(function (c) {
          var body = String(c.body || '');
          var idx = body.indexOf(q);
          var times = 0;
          while (idx >= 0 && times < 3) { found.push({ key: c.key, title: c.title, at: idx }); idx = body.indexOf(q, idx + q.length); times++; }
        });
        if (!found.length) { hits.appendChild(emptyBox('手册里没有「' + q + '」。换个说法，或看第八章故障处理。')); return; }
        hits.appendChild(el('p', 'note', '找到 ' + found.length + ' 处，点条目直接跳到那一章：'));
        var ul = el('ul', 'list');
        found.forEach(function (f) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          var ch = (m.chapters || []).filter(function (c) { return c.key === f.key; })[0] || {};
          var snip = String(ch.body || '').slice(Math.max(0, f.at - 30), f.at + 60).replace(/\s+/g, ' ');
          b.appendChild(el('div', 't', f.title));
          b.appendChild(el('div', 'hint', '…' + snip + '…'));
          b.addEventListener('click', function () { manualHighlight = q; go('#/me/manual/' + f.key); });
          li.appendChild(b); ul.appendChild(li);
        });
        hits.appendChild(ul);
      }
      btn.addEventListener('click', doSearch);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });

      // 目录 或 章节正文
      var content = el('div');
      wrap.appendChild(content);

      function showToc() {
        content.textContent = '';
        content.appendChild(el('h2', null, '目录'));
        var ul = el('ul', 'list');
        (m.chapters || []).forEach(function (c) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', c.title));
          b.appendChild(el('div', 'id', (c.words || 0) + ' 字'));
          b.addEventListener('click', function () { go('#/me/manual/' + c.key); });
          li.appendChild(b); ul.appendChild(li);
        });
        content.appendChild(ul);
        content.appendChild(el('p', 'note', '手册讲"怎么用、怎么查、出问题怎么办"；功能到底做到哪一步，看《功能状态清单》。'));
      }

      function showChapter(key, highlightArg) {
        var highlight = highlightArg || manualHighlight;
        manualHighlight = '';
        var ch = (m.chapters || []).filter(function (c) { return c.key === key; })[0];
        content.textContent = '';
        if (!ch) { content.appendChild(emptyBox('这一章不存在，可能目录变了。')); return; }
        var back = el('button', 'ghost', '← 返回目录');
        back.type = 'button';
        back.addEventListener('click', function () { go('#/me/manual'); });
        content.appendChild(back);
        var title = el('h2', null, ch.title);
        content.appendChild(title);
        var bodyBox = el('div', 'md');
        mdToNodes(ch.body, bodyBox);
        content.appendChild(bodyBox);
        if (highlight) {
          content.appendChild(el('p', 'note', '搜索词「' + highlight + '」在本章内，可用手机浏览器的页内查找定位。'));
        }
        var next = (m.chapters || [])[(m.chapters || []).map(function (c) { return c.key; }).indexOf(key) + 1];
        var row = el('div', 'row wraprow');
        if (next) {
          var nb = el('button', 'primary', '下一章：' + next.title);
          nb.type = 'button';
          nb.addEventListener('click', function () { go('#/me/manual/' + next.key); });
          row.appendChild(nb);
        }
        content.appendChild(row);
        // 底部反馈入口：写进你自己的收件箱，不发给任何第三方
        var fb = el('button', 'ghost', '这一段看不懂？记一条反馈');
        fb.type = 'button';
        fb.addEventListener('click', function () {
          fb.disabled = true;
          api('/m/api/inbox', {
            method: 'POST',
            body: JSON.stringify({
              content: '【手册反馈】' + ch.title + '：（写下你没看懂或做不到的地方）',
              created_at: new Date().toISOString(), source_platform: 'manual'
            })
          }).then(function (d) {
            fb.disabled = false;
            fb.textContent = d && d.inbox_id ? '已记到你的原话（编号 ' + d.inbox_id + '），下次改手册时会一起看' : '没存上，重试一次';
          }, function () { fb.disabled = false; fb.textContent = '反馈没存上：网络或密钥问题'; });
        });
        content.appendChild(fb);
        content.appendChild(el('p', 'note', '反馈只存进你自己的档案库，不会发给模型服务商。'));
        try { window.scrollTo(0, 0); } catch (e) { }
      }

      box.appendChild(wrap);
      if (chKey) showChapter(chKey); else showToc();
    }, function (e) {
      box.textContent = '';
      box.appendChild(emptyBox('手册读取失败：' + e.message + '。其他功能不受影响。'));
    });
  }

  function panelTitle(text) {
    var h = $('panelMe') ? $('panelMe').querySelector('h1') : null;
    if (h) h.textContent = text;
  }

  function meCrumbs(box, title) {
    var cr = el('div', 'crumbs');
    var b = el('button', null, '← 我的');
    b.type = 'button';
    b.addEventListener('click', function () { go('#/me'); });
    cr.appendChild(b);
    if (title) cr.appendChild(el('span', null, ' / ' + title));
    box.appendChild(cr);
  }
  function meSection(box, label) {
    var d = el('div', 'section-label');
    d.appendChild(el('h2', null, label));
    box.appendChild(d);
    return d;
  }
  function meRow(label, value, fn) {
    var li = el('li');
    var b = el('button', 'setrow' + (fn ? '' : ' static'));
    b.type = 'button';
    b.appendChild(el('span', 'lab', label));
    if (value !== undefined && value !== null && value !== '') b.appendChild(el('span', 'val', value));
    if (fn) b.appendChild(el('span', 'chev', '›'));
    if (fn) b.addEventListener('click', fn);
    li.appendChild(b);
    return li;
  }
  function meLinkRow(label, hash) {
    return meRow(label, '', function () { go(hash); });
  }
  function actRow(kind, title, meta, route) {
    var d = el('div', 'act');
    d.appendChild(el('span', 'a-dot'));
    var body = el('div', 'a-body');
    body.appendChild(el('div', 'a-t', title));
    body.appendChild(el('div', 'a-m', meta));
    d.appendChild(body);
    d.appendChild(el('span', 'a-k', kind));
    if (route) {
      d.style.cursor = 'pointer';
      d.addEventListener('click', function () { go(route); });
    }
    return d;
  }

  function renderMe(parts) {
    var box = $('meBody');
    box.textContent = '';
    panelTitle('我的');
    var sub = (parts && parts[0]) || '';
    if (sub === 'manual') { panelTitle('使用手册'); renderManual(parts[1]); return; }
    if (sub === 'models') { panelTitle('模型与服务'); renderModelsPage(box); return; }
    if (sub === 'status') { panelTitle('系统状态'); renderSystemPage(box); return; }
    if (sub === 'privacy') { panelTitle('数据与隐私'); renderPrivacyPage(box); return; }
    if (sub === 'activity') { panelTitle('最近活动'); renderActivityPage(box); return; }
    renderMeHome(box);
  }

  function renderMeHome(box) {
    var sline = el('div', 'statusline');
    sline.appendChild(el('span', 'dot', ''));
    sline.appendChild(el('span', null, '正在读取云端状态…'));
    box.appendChild(sline);

    meSection(box, '个人区域');
    var actBox = el('div');
    actBox.appendChild(emptyBox('读取中…'));
    box.appendChild(actBox);

    var list1 = el('ul', 'setlist');
    var awaitVal = '—', queueVal = '—';
    var rowAwait = meRow('待你确认', awaitVal, function () { go('#/archive/review'); });
    var rowQueue = meRow('本机待同步', queueVal, null);
    rowQueue.querySelector('.setrow').addEventListener('click', function () {
      var hint = $('syncQueueHint');
      if (hint) hint.classList.toggle('hidden');
    });
    list1.appendChild(rowAwait);
    list1.appendChild(rowQueue);
    list1.appendChild(meRow('今日与本周回顾', '查看', function () {
      var d = $('meDigest');
      if (d) d.classList.toggle('hidden');
      if (d && d.className.indexOf('hidden') < 0 && !d.getAttribute('data-loaded')) loadDigest('day', d);
    }));
    box.appendChild(list1);

    var queueHint = el('p', 'quiet hidden');
    queueHint.id = 'syncQueueHint';
    box.appendChild(queueHint);
    var qBtns = el('div', 'toolbar hidden');
    qBtns.id = 'syncQueueActions';
    var retryBtn = el('button', 'ghost', '立即补传');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', function () {
      queueHint.textContent = '补传中…';
      flushQueue(function (r) {
        queueHint.textContent = '本次补传成功 ' + (r && r.sent ? r.sent : 0) + ' 条，本机仍剩 ' + ((r && r.left) || 0) + ' 条。';
        loadHomeCounts();
      });
    });
    var clearBtn = el('button', 'link', '清空本机队列');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', function () {
      var arr = readQueue();
      if (!arr.length) { queueHint.textContent = '本机队列本来就是空的。'; return; }
      if (!window.confirm('确定丢掉本机暂存的 ' + arr.length + ' 条？它们从未进入云端。')) return;
      writeQueue([]);
      queueHint.textContent = '已清空本机队列（' + arr.length + ' 条从未上云，云端数据未受影响）。';
      loadHomeCounts();
    });
    qBtns.appendChild(retryBtn);
    qBtns.appendChild(clearBtn);
    box.appendChild(qBtns);

    var digestBox = el('div');
    digestBox.id = 'meDigest';
    digestBox.className = 'hidden';
    box.appendChild(digestBox);

    // 确认与纠正记录（默认收起，保留全部历史）
    var reviewBox = el('div');
    reviewBox.appendChild(el('div', 'section-label')).appendChild(el('h2', null, '你的确认与纠正记录'));
    var detR = el('details', 'sec');
    detR.appendChild(el('summary', null, '展开最近 15 条'));
    var revBody = el('div');
    detR.appendChild(revBody);
    detR.addEventListener('toggle', function () {
      if (!detR.open || detR.getAttribute('data-loaded')) return;
      detR.setAttribute('data-loaded', '1');
      api('/m/api/review/history?limit=15').then(function (d) {
        var ul = el('ul', 'list');
        (d.entries || []).forEach(function (x) {
          var li = el('li');
          li.appendChild(el('div', 'd', ({ confirm: '确认', reject: '拒绝', revise_confirm: '修改后确认', normalize: '状态归位', correct_name: '姓名更正', apply_to_entity: '写回档案字段' })[x.action] || x.action));
          li.appendChild(el('div', 'id', x.entity_type + ' ' + x.entity_id + ' · ' + (x.created_at || '')));
          if (x.reason) li.appendChild(el('div', 'hint', x.reason));
          ul.appendChild(li);
        });
        if (!(d.entries || []).length) ul.appendChild(el('li', 'empty', '还没有确认操作记录。'));
        revBody.textContent = '';
        revBody.appendChild(ul);
      }).catch(function () { revBody.textContent = '操作记录读取失败。'; });
    });
    reviewBox.appendChild(detR);
    box.appendChild(reviewBox);

    // 偏好与原则（默认收起）
    var prefBox = el('div');
    prefBox.appendChild(el('div', 'section-label')).appendChild(el('h2', null, '你的偏好与原则'));
    var detP = el('details', 'sec');
    detP.appendChild(el('summary', null, '展开偏好、方法与观察到的倾向'));
    var prefBody = el('div');
    detP.appendChild(prefBody);
    detP.addEventListener('toggle', function () {
      if (!detP.open || detP.getAttribute('data-loaded')) return;
      detP.setAttribute('data-loaded', '1');
      prefBody.appendChild(emptyBox('读取中…'));
      api('/m/api/archive/personalization').then(function (d) {
        prefBody.textContent = '';
        [d.explicit_preferences, d.wide_time_method, d.observed_tendencies].forEach(function (g) {
          if (!g) return;
          var items = g.hits || g.items || [];
          prefBody.appendChild(el('h3', null, g.label + '（' + items.length + '）'));
          prefBody.appendChild(el('div', 'hint', g.note || ''));
          var ul = el('ul', 'list');
          items.slice(0, 6).forEach(function (x) {
            var li = el('li');
            if (!x.title && x.action) {
              li.appendChild(el('div', 'd', (x.action || '') + ' · ' + (x.entity_id || '')));
              li.appendChild(el('div', 'id', x.created_at || ''));
            } else {
              var b = el('button', 'item');
              b.type = 'button';
              b.appendChild(el('div', 't', x.title || x.id));
              if (x.excerpt) b.appendChild(el('div', 'd', String(x.excerpt).replace(/\n+/g, ' ').slice(0, 160)));
              b.addEventListener('click', function () { if (x.route) go(x.route); });
              li.appendChild(b);
            }
            ul.appendChild(li);
          });
          if (!items.length) ul.appendChild(el('li', 'empty', '还没有这类内容。'));
          prefBody.appendChild(ul);
        });
        prefBody.appendChild(el('p', 'note', '这些是记录里的偏好与倾向，不是给你贴的永久标签。'));
      }).catch(function () { prefBody.textContent = '偏好内容读取失败。'; });
    });
    prefBox.appendChild(detP);
    box.appendChild(prefBox);

    // 使用与帮助
    meSection(box, '使用与帮助');
    var helpBtn = el('button', 'primary', '打开使用手册');
    helpBtn.type = 'button';
    helpBtn.addEventListener('click', function () { go('#/me/manual'); });
    helpBtn.style.width = '100%';
    box.appendChild(helpBtn);
    var list2 = el('ul', 'setlist');
    list2.appendChild(meLinkRow('常见问题与故障处理', '#/me/manual/ch7'));
    list2.appendChild(meLinkRow('使用手册目录', '#/me/manual'));
    box.appendChild(list2);

    // 系统与服务
    meSection(box, '系统与服务');
    var list3 = el('ul', 'setlist');
    var modelsRow = meRow('模型与服务', '读取中…', function () { go('#/me/models'); });
    var statusRow = meRow('系统状态', '读取中…', function () { go('#/me/status'); });
    list3.appendChild(modelsRow);
    list3.appendChild(statusRow);
    list3.appendChild(meLinkRow('数据与隐私', '#/me/privacy'));
    list3.appendChild(meLinkRow('客户端与权限', '#/me/manual/ch6'));
    list3.appendChild(meLinkRow('系统运行文档', '#/archive/system'));
    var aboutRow = meRow('关于 LifeOS', '读取中…');
    list3.appendChild(aboutRow);
    box.appendChild(list3);
    box.appendChild(el('p', 'note', 'LifeOS Cloud · 云端 D1 是唯一权威数据源；本机密钥只保存在这台设备。'));

    // ---- 异步填充 ----
    function loadHomeCounts() {
      var n = readQueue().length;
      rowQueue.querySelector('.val').textContent = n ? (n + ' 条未上云') : '没有待同步';
      qBtns.classList.toggle('hidden', !n);
      var hint = $('syncQueueHint');
      if (hint && n) { hint.classList.remove('hidden'); hint.textContent = '这 ' + n + ' 条还在本机，没有成为云端正式数据。联网后可点「立即补传」。'; }
      if (!n) { if (hint) hint.classList.add('hidden'); qBtns.classList.add('hidden'); }
    }
    loadHomeCounts();
    updateQueueBadge();

    api('/m/api/sync/status').then(function (d) {
      var c = d.counts || {};
      rowAwait.querySelector('.val').textContent = (c.awaiting_user || 0) ? ((c.awaiting_user || 0) + ' 条') : '没有待确认';
      sline.textContent = '';
      sline.appendChild(el('span', 'dot ' + ((c.failed || 0) ? 'err' : 'ok')));
      sline.appendChild(el('span', null, '云端已保存 ' + (c.saved || 0) + ' 条原话' +
        ((c.organize_pending || 0) ? (' · ' + c.organize_pending + ' 条待整理') : '') +
        ((c.organize_failed || 0) ? (' · ' + c.organize_failed + ' 条整理失败') : '') +
        ((c.awaiting_user || 0) ? (' · ' + c.awaiting_user + ' 条待你确认') : '')));
    }).catch(function () {
      sline.textContent = '';
      sline.appendChild(el('span', 'dot err'));
      sline.appendChild(el('span', null, '云端状态读取失败；已保存的内容不会因此丢失。'));
    });

    api('/m/api/models/overview').then(function (d) {
      modelsRow.querySelector('.val').textContent = '已配置 ' + d.summary.configured + ' / ' + d.summary.providers + ' 家';
    }).catch(function () { modelsRow.querySelector('.val').textContent = '读取失败'; });

    api('/m/api/system/checks').then(function (h) {
      var bad = (h.checks || []).filter(function (c) { return c.state === 'bad'; }).length;
      var att = (h.checks || []).filter(function (c) { return c.state === 'attention'; }).length;
      statusRow.querySelector('.val').textContent = bad ? ('有 ' + bad + ' 项异常') : (att ? ('运行正常 · ' + att + ' 项可补充') : '运行正常');
    }).catch(function () { statusRow.querySelector('.val').textContent = '读取失败'; });

    Promise.all([
      fetch('/health').then(function (r) { return r.json(); }).catch(function () { return {}; }),
      api('/m/api/manual').catch(function () { return {}; })
    ]).then(function (rs) {
      var h = rs[0] || {}, mn = rs[1] || {};
      aboutRow.querySelector('.val').textContent = (h.version || '版本未知') + ' · 手册 ' + (mn.version || '未加载');
    });

    function loadDigest(scope, host) {
      host.setAttribute('data-loaded', '1');
      host.textContent = '';
      var seg = el('div', 'seg');
      var b1 = el('button', scope === 'day' ? 'on' : null, '今天');
      var b2 = el('button', scope === 'week' ? 'on' : null, '本周');
      b1.type = 'button'; b2.type = 'button';
      seg.appendChild(b1); seg.appendChild(b2);
      var result = el('div');
      result.appendChild(emptyBox('汇总中…'));
      host.appendChild(seg); host.appendChild(result);
      function load(s, btn) {
        b1.classList.toggle('on', s === 'day');
        b2.classList.toggle('on', s === 'week');
        result.textContent = '';
        result.appendChild(emptyBox('汇总中…'));
        api('/m/api/archive/digest?scope=' + s).then(function (d) {
          result.textContent = '';
          if (!(d.new_raw_notes || []).length && !(d.new_or_edited_archive_rows || []).length) {
            result.appendChild(emptyBox('这段时间没有新增记录。'));
            return;
          }
          if ((d.new_raw_notes || []).length) {
            result.appendChild(el('h3', null, '新增原话 ' + d.new_raw_notes.length + ' 条'));
            var ul = el('ul', 'list');
            d.new_raw_notes.forEach(function (x) {
              var li = el('li');
              li.appendChild(el('div', 'd', String(x.excerpt || '')));
              li.appendChild(el('div', 'id', fmtTime(x.received_at) + ' · ' + x.inbox_id));
              ul.appendChild(li);
            });
            result.appendChild(ul);
          }
          if ((d.new_or_edited_archive_rows || []).length) {
            result.appendChild(el('h3', null, '云端新增/变动的档案记录 ' + d.new_or_edited_archive_rows.length + ' 条'));
            var ul2 = el('ul', 'list');
            d.new_or_edited_archive_rows.forEach(function (e) {
              var li = el('li');
              var b = el('button', 'item');
              b.type = 'button';
              b.appendChild(el('div', 't', dateLabel(e.date, e.date_precision) + '　' + e.title));
              b.appendChild(el('div', 'd', e.cred_label || ''));
              b.addEventListener('click', function () { go('#/archive/event/' + e.event_id); });
              li.appendChild(b);
              ul2.appendChild(li);
            });
            result.appendChild(ul2);
          }
          if ((d.theme_counts || []).length) {
            result.appendChild(el('div', 'hint', '主题分布：' + d.theme_counts.map(function (x) { return x.theme + ' ' + x.n; }).join('、')));
          }
          result.appendChild(el('div', 'hint', '待确认 ' + (d.pending_confirm || 0) + ' 项 · 冲突 ' + (d.open_conflicts || 0) + ' 项'));
          result.appendChild(el('p', 'note', d.note || ''));
        }).catch(function () { result.textContent = ''; result.appendChild(emptyBox('回顾读取失败。')); });
      }
      b1.addEventListener('click', function () { load('day', b1); });
      b2.addEventListener('click', function () { load('week', b2); });
      load(scope, scope === 'day' ? b1 : b2);
    }

    // 最近活动预览
    api('/m/api/archive/recent?days=14&limit=3').then(function (d) {
      actBox.textContent = '';
      var items = [];
      (d.raw_notes || []).forEach(function (x) {
        items.push({ at: x.received_at, kind: '原话', title: String(x.excerpt || '').slice(0, 90), route: '#/archive/raw/' + x.inbox_id });
      });
      (d.events || []).forEach(function (x) {
        items.push({ at: x.created_at, kind: '档案', title: x.title, route: '#/archive/event/' + x.event_id });
      });
      (d.documents || []).forEach(function (x) {
        items.push({ at: x.updated_at, kind: '文档', title: x.title, route: '#/archive/document/' + x.doc_id });
      });
      items.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
      if (!items.length) { actBox.appendChild(emptyBox('最近 14 天云端没有新增。')); }
      items.slice(0, 3).forEach(function (x) { actBox.appendChild(actRow(x.kind, x.title, fmtTime(x.at), x.route)); });
      var more = el('button', 'link', '查看全部最近活动');
      more.type = 'button';
      more.addEventListener('click', function () { go('#/me/activity'); });
      actBox.appendChild(more);
    }).catch(function () { actBox.textContent = ''; actBox.appendChild(emptyBox('最近活动读取失败。')); });
  }

  function renderModelsPage(box) {
    meCrumbs(box, '模型与服务');
    box.appendChild(el('p', 'hint', '看清楚：哪个模型在用、配没配好、额度从哪来。密钥只在云端，不显示、不写前端。'));
    var activeBox = el('div');
    activeBox.appendChild(emptyBox('读取当前模型…'));
    box.appendChild(activeBox);
    var expiryBox = el('div');
    box.appendChild(expiryBox);
    var budgetBox = el('div');
    box.appendChild(budgetBox);
    var listHost = el('div');
    box.appendChild(listHost);
    var guideBox = el('div');
    guideBox.id = 'modelGuideBox';
    box.appendChild(guideBox);

    api('/m/api/assistant/config').then(function (c) {
      activeBox.textContent = '';
      var card = el('div', 'banner');
      var b = el('div');
      b.appendChild(el('div', 'b-t', '当前使用规则'));
      b.appendChild(el('div', 'hint', '轻量模式：智谱 GLM-5.3-Flash 优先；被拒时自动改用 FlashX；再兜底到 Workers AI；OpenRouter 只在其他免费通道都不可用时最后尝试。'));
      b.appendChild(el('div', 'hint', '深度模式：按云端配置的 ' + (c.model_display || c.model_requested) + '；付费调用会先让你确认预算。'));
      b.appendChild(el('div', 'quiet', '价格时段：' + (c.peak ? '高峰' : '非高峰') + '；汇率与单价来源：' + (c.price_source || '—') + '（更新 ' + (c.price_accessed || '—') + '）。'));
      card.appendChild(b);
      activeBox.appendChild(card);
      activeBox.appendChild(el('p', 'note', '模型切换在云端配置里完成（AI_MODEL），手机端不直接改 Key，避免误用付费通道。'));
    }).catch(function () {
      activeBox.textContent = '';
      activeBox.appendChild(emptyBox('当前模型读取失败。'));
    });

    api('/m/api/models/overview').then(function (d) {
      // 赠送额度到期提醒：只显示一次，靠近模型列表；7 天内变红
      expiryBox.textContent = '';
      var exp = (d.models || []).filter(function (x) { return x.expires_at; })[0];
      if (exp) {
        var dt = new Date(exp.expires_at);
        var days = Math.ceil((dt.getTime() - Date.now()) / 86400000);
        var line = el('div', 'banner' + (days <= 7 ? ' err' : ''));
        var eb = el('div');
        eb.appendChild(el('div', 'b-t', '赠送额度到期提醒'));
        eb.appendChild(el('div', 'hint', '最近到期：' + String(exp.expires_at).slice(0, 10) +
          (isFinite(days) ? ('（' + (days > 0 ? days + ' 天后' : '已到期') + '）') : '') +
          (exp.expires_note ? ('　' + exp.expires_note) : '')));
        eb.appendChild(el('div', 'quiet', '到期后智谱通道会停用，不会自动切到付费模型；具体余额以智谱控制台为准。'));
        line.appendChild(eb);
        expiryBox.appendChild(line);
      }
      // 预算
      budgetBox.textContent = '';
      var bg = d.budget;
      if (bg) {
        budgetBox.appendChild(el('h2', null, '费用保护'));
        var lines = el('div', 'meta');
        lines.textContent = '每日上限 ¥' + Number(bg.limits.daily).toFixed(2) + '，今日已用 ¥' + Number(bg.spend.daily_cny).toFixed(4) +
          '；每月上限 ¥' + Number(bg.limits.monthly).toFixed(2) + '，本月已用 ¥' + Number(bg.spend.monthly_cny).toFixed(4) +
          '\n付费调用需要你确认；额度耗尽时不会自动切到付费服务。';
        budgetBox.appendChild(lines);
        var bar = el('div', 'bar');
        var fill = el('i');
        var pct = bg.limits.monthly ? Math.min(100, (bg.spend.monthly_cny / bg.limits.monthly) * 100) : 0;
        fill.style.width = pct.toFixed(1) + '%';
        bar.appendChild(fill);
        budgetBox.appendChild(bar);
      }

      listHost.textContent = '';
      listHost.appendChild(el('h2', null, '模型列表'));
      var rows = (d.models || []).slice().sort(function (a, b) {
        return (b.configured - a.configured) || (a.free === b.free ? 0 : (a.free ? -1 : 1));
      });
      var showAll = false;
      var listBox = el('div');
      listHost.appendChild(listBox);
      function paint() {
        listBox.textContent = '';
        rows.forEach(function (m) {
          if (!showAll && !m.configured) return;
          var card = el('div', 'rv');
          var head = el('div', 'row');
          var left = el('div');
          left.appendChild(el('div', 't', m.name));
          left.appendChild(el('div', 'quiet', m.provider_name + ' · ' + (m.free ? '免费' : '付费') + (m.can_read_archive ? ' · 可读个人档案' : ' · 不读个人档案')));
          head.appendChild(left);
          head.appendChild(el('span', m.configured ? 'chip confirmed' : 'chip incomplete', m.state_label));
          card.appendChild(head);
          card.appendChild(el('div', 'hint', m.quota.text));
          card.appendChild(el('div', 'quiet', m.usage_today.label));
          if (m.missing && m.missing.length) card.appendChild(el('div', 'hint', '缺少：' + m.missing.join('、')));
          if (m.configured && m.free) {
            var tr = el('div', 'toolbar');
            var tb = el('button', 'ghost', '测试连接');
            tb.type = 'button';
            var tout = el('span', 'quiet', '');
            tb.addEventListener('click', function () {
              tb.disabled = true;
              tb.textContent = '测试中…';
              tout.textContent = '';
              api('/m/api/models/test', { method: 'POST', body: JSON.stringify({ provider: m.provider, model: m.model }) })
                .then(function (r) {
                  tb.textContent = '再测一次';
                  tb.disabled = false;
                  tout.textContent = r.ok
                    ? ('连接正常 · ' + (r.model || '') + ' · ' + (r.latency_ms || 0) + 'ms' + (r.usage && r.usage.total_tokens ? (' · ' + r.usage.total_tokens + ' tokens') : ''))
                    : ('连接失败：' + (r.code || '未知') + (r.detail ? ('　' + String(r.detail).slice(0, 120)) : ''));
                  tout.className = 'quiet' + (r.ok ? '' : ' msg err');
                })
                .catch(function (e2) {
                  tb.textContent = '再测一次';
                  tb.disabled = false;
                  tout.textContent = '测试失败：' + e2.message;
                  tout.className = 'quiet msg err';
                });
            });
            tr.appendChild(tb);
            card.appendChild(tr);
            card.appendChild(tout);
          }
          if (!m.configured) {
            var g = el('button', 'ghost', '如何配置 ' + m.provider_name);
            g.type = 'button';
            g.addEventListener('click', function () { showGuide(m.provider); });
            card.appendChild(g);
          }
          listBox.appendChild(card);
        });
      }
      var toggle = el('button', 'link', '显示未配置的 ' + d.summary.unconfigured + ' 家');
      toggle.type = 'button';
      toggle.addEventListener('click', function () {
        showAll = !showAll;
        toggle.textContent = showAll ? '只看已配置的' : ('显示未配置的 ' + d.summary.unconfigured + ' 家');
        paint();
      });
      paint();
      if (d.summary.unconfigured) listHost.appendChild(toggle);
      listHost.appendChild(el('p', 'note', d.note || ''));

      function showGuide(provider) {
        guideBox.textContent = '';
        guideBox.appendChild(emptyBox('读取配置教程…'));
        api('/m/api/models/guide?provider=' + encodeURIComponent(provider)).then(function (g) {
          guideBox.textContent = '';
          var it = (g.guides || [])[0];
          if (!it) { guideBox.appendChild(emptyBox('没有这个提供商的指南。')); return; }
          var card = el('div', 'guide');
          card.appendChild(el('h3', null, it.title + '　' + (it.configured ? '已配置' : '未配置')));
          card.appendChild(el('div', 'hint', it.what));
          card.appendChild(el('div', 'hint', '用途：' + it.use_in_lifeos));
          card.appendChild(el('div', 'hint', (it.archive_allowed ? '允许读取个人档案' : '不允许读取个人档案') + (it.archive_note ? ('　' + it.archive_note) : '')));
          card.appendChild(el('div', 'meta', '需要注册：' + it.conditions.signup + '\n免费：' + it.conditions.free + '\n付费：' + it.conditions.paid +
            '\n限制：' + it.conditions.limits + '\n资格要求：' + it.conditions.eligibility + '\n支付方式：' + it.conditions.card));
          card.appendChild(el('h3', null, '配置步骤'));
          card.appendChild(el('div', 'sec-body', (it.steps || []).map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n')));
          card.appendChild(el('div', 'hint', '验证方式：' + (it.verify || '')));
          if (it.missing && it.missing.length) card.appendChild(el('div', 'hint', '当前缺少：' + it.missing.join('、')));
          var links = el('div', 'sec-body');
          Object.keys(it.official || {}).forEach(function (k) {
            var v = String(it.official[k] || '');
            var line = el('div');
            line.appendChild(document.createTextNode(k + '：'));
            if (/^https?:\/\//.test(v)) {
              var a = el('a', null, v);
              a.href = v; a.target = '_blank'; a.rel = 'noopener noreferrer';
              a.style.color = 'var(--ink)';
              line.appendChild(a);
            } else line.appendChild(document.createTextNode(v));
            links.appendChild(line);
          });
          card.appendChild(links);
          card.appendChild(el('p', 'note', (g.safety || []).join('\n')));
          guideBox.appendChild(card);
          try { guideBox.scrollIntoView({ block: 'nearest' }); } catch (e) {}
        }).catch(function (e) { guideBox.textContent = ''; guideBox.appendChild(emptyBox('指南读取失败：' + e.message)); });
      }
    }).catch(function () {
      listHost.textContent = '';
      listHost.appendChild(emptyBox('模型状态读取失败。'));
    });
  }

  function renderSystemPage(box) {
    meCrumbs(box, '系统状态');
    var head = el('div');
    box.appendChild(head);
    var list = el('div');
    box.appendChild(list);
    box.appendChild(el('p', 'note', '健康检查只发现和报告，不会自动删除、合并、改名或修改人物关系。'));
    function load() {
      head.textContent = '';
      head.appendChild(emptyBox('检查中…'));
      list.textContent = '';
      api('/m/api/system/checks').then(function (h) {
        head.textContent = '';
        var checks = h.checks || [];
        var bad = checks.filter(function (c) { return c.state === 'bad'; });
        var att = checks.filter(function (c) { return c.state === 'attention'; });
        var line = el('div', 'banner ' + (bad.length ? 'err' : (att.length ? '' : 'ok')));
        var b = el('div');
        b.appendChild(el('div', 'b-t', bad.length ? ('有 ' + bad.length + ' 项异常') : (att.length ? ('核心服务正常 · ' + att.length + ' 项可以慢慢补') : '一切正常')));
        b.appendChild(el('div', 'hint', (h.safety_note || '') + ' 共 ' + checks.length + ' 项检查。'));
        line.appendChild(b);
        head.appendChild(line);
        var pills = el('div', 'chips');
        [['db', '数据库'], ['kv', '缓存'], ['ai_recent', 'AI 服务']].forEach(function (p) {
          var c = checks.filter(function (x) { return x.key === p[0]; })[0] || {};
          pills.appendChild(el('span', statePill(c.state || 'ok'), p[1] + '：' + (c.state === 'bad' ? '异常' : (c.state === 'attention' ? '可补充' : '正常'))));
        });
        head.appendChild(pills);

        if (att.length || bad.length) {
          list.appendChild(el('h2', null, '需要留意'));
          var ul = el('ul', 'setlist');
          (bad.concat(att)).forEach(function (c) {
            var route = null;
            if (c.key === 'awaiting_user' || c.key === 'draft_events') route = '#/archive/review';
            else if (c.key === 'open_conflicts') route = '#/archive/conflicts';
            else if (c.key === 'assets_not_imported') route = '#/archive/assets';
            else if (c.key === 'events_no_date' || c.key === 'events_precision_unknown') route = '#/archive/timeline';
            else if (c.key === 'dup_persons') route = '#/archive/persons';
            else if (c.key === 'inbox_pending') route = '#/record';
            var cnt = c.count != null ? c.count
              : (c.items ? c.items.reduce(function (n, x) { return n + (x.n || 0); }, 0) : null);
            var li = meRow(c.label, cnt ? String(cnt) : '', route ? function () { go(route); } : null);
            if (c.detail) li.appendChild(el('p', 'hint', c.detail));
            ul.appendChild(li);
          });
          list.appendChild(ul);
        }
        var det = el('details', 'sec');
        det.appendChild(el('summary', null, '全部 ' + checks.length + ' 项技术检查'));
        var txt = '';
        checks.forEach(function (c) {
          txt += (c.state === 'bad' ? '✗ ' : c.state === 'attention' ? '! ' : '✓ ') + c.label +
            (c.count != null ? ('：' + c.count) : '') + (c.detail ? ('　' + c.detail) : '') + '\n';
        });
        det.appendChild(el('div', 'sec-body', txt));
        list.appendChild(det);
        var again = el('button', 'ghost', '重新检查');
        again.type = 'button';
        again.addEventListener('click', load);
        list.appendChild(again);
      }).catch(function (e) {
        head.textContent = '';
        head.appendChild(emptyBox('系统状态读取失败：' + e.message));
      });
    }
    load();
  }

  function renderPrivacyPage(box) {
    meCrumbs(box, '数据与隐私');
    box.appendChild(el('h2', null, '普通界面的展示规则'));
    box.appendChild(el('p', 'hint', '身份证号与手机号在页面上自动打码；完整原件仍保留在云端，需要时通过受控接口读取，不在普通页面回显。'));
    box.appendChild(el('p', 'hint', '个人档案正文只发给允许读档案的通道。第三方免费模型即使配了 Key，也拿不到档案。'));

    box.appendChild(el('h2', null, '谁能读你的档案'));
    var det = el('div');
    det.appendChild(emptyBox('读取中…'));
    box.appendChild(det);
    api('/m/api/ai/status').then(function (s) {
      det.textContent = '';
      var ul = el('ul', 'list');
      (s.providers || []).forEach(function (p) {
        var li = el('li');
        li.appendChild(el('div', 'd', p.name + '：' + (p.configured ? '已配置' : '未配置') + (p.archive_allowed ? '，允许读档案' : '，不允许读档案')));
        ul.appendChild(li);
      });
      det.appendChild(ul);
      det.appendChild(el('p', 'note', '第三方通道参与通用问题的开关：AI_ALLOW_THIRD_PARTY_GENERAL。默认关闭；本次为让智谱参与通用问答已在云端开启，只影响不读档案的通用问题。'));
    }).catch(function () { det.textContent = ''; det.appendChild(emptyBox('状态读取失败。')); });

    box.appendChild(el('h2', null, '数据放在哪里'));
    box.appendChild(el('p', 'hint', '云端 D1 是唯一权威数据源；KV 只是缓存，不作为第二事实源。本机的「我的个人数据库」是工作副本，坚果云是派生镜像，都不是权威。'));
    box.appendChild(el('h2', null, '本机密钥'));
    box.appendChild(el('p', 'hint', '访问密钥只存在这台设备的浏览器里，不上传、不写入页面或 URL。换手机或怀疑泄露时，清除本机密钥并在云端轮换。'));
    var btn = el('button', 'ghost', '查看安全与权限章节');
    btn.type = 'button';
    btn.addEventListener('click', function () { go('#/me/manual/ch6'); });
    box.appendChild(btn);
  }

  function renderActivityPage(box) {
    meCrumbs(box, '最近活动');
    box.appendChild(el('p', 'hint', '按云端写入时间列出最近发生的变化；它不代表你的生活只发生了这些。'));
    var cloud = el('div');
    cloud.appendChild(emptyBox('读取中…'));
    box.appendChild(cloud);
    api('/m/api/archive/recent?days=30&limit=20').then(function (d) {
      cloud.textContent = '';
      var items = [];
      (d.raw_notes || []).forEach(function (x) {
        items.push({ at: x.received_at, kind: '原话', title: String(x.excerpt || '').slice(0, 100), route: '#/archive/raw/' + x.inbox_id });
      });
      (d.events || []).forEach(function (x) {
        items.push({ at: x.created_at, kind: '档案', title: x.title + (x.cred_label ? (' · ' + x.cred_label) : ''), route: '#/archive/event/' + x.event_id });
      });
      (d.documents || []).forEach(function (x) {
        items.push({ at: x.updated_at, kind: '文档', title: x.title, route: '#/archive/document/' + x.doc_id });
      });
      items.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
      if (!items.length) { cloud.appendChild(emptyBox('最近 30 天云端没有新增。')); return; }
      items.slice(0, 30).forEach(function (x) { cloud.appendChild(actRow(x.kind, x.title, fmtTime(x.at), x.route)); });
      cloud.appendChild(el('p', 'note', d.note || ''));
    }).catch(function () { cloud.textContent = ''; cloud.appendChild(emptyBox('最近活动读取失败。')); });

    box.appendChild(el('h2', null, '你的确认与纠正'));
    var rev = el('div');
    rev.appendChild(emptyBox('读取中…'));
    box.appendChild(rev);
    api('/m/api/review/history?limit=15').then(function (d) {
      rev.textContent = '';
      var ul = el('ul', 'list');
      (d.entries || []).forEach(function (x) {
        var li = el('li');
        li.appendChild(el('div', 'd', ({ confirm: '确认', reject: '拒绝', revise_confirm: '修改后确认', normalize: '状态归位', correct_name: '姓名更正', apply_to_entity: '写回档案字段' })[x.action] || x.action));
        li.appendChild(el('div', 'id', x.entity_type + ' ' + x.entity_id + ' · ' + (x.created_at || '')));
        if (x.reason) li.appendChild(el('div', 'hint', x.reason));
        ul.appendChild(li);
      });
      if (!(d.entries || []).length) ul.appendChild(el('li', 'empty', '还没有确认操作记录。'));
      rev.appendChild(ul);
    }).catch(function () { rev.textContent = ''; rev.appendChild(emptyBox('确认记录读取失败。')); });

    box.appendChild(el('h2', null, '这台设备读过什么'));
    var local = el('ul', 'list');
    var reads = recentReads();
    if (!reads.length) local.appendChild(el('li', 'empty', '这台设备还没有阅读记录。'));
    reads.slice(0, 15).forEach(function (x) {
      var li = el('li');
      var b = el('button', 'item');
      b.type = 'button';
      b.appendChild(el('div', 't', x.title));
      b.appendChild(el('div', 'd', (x.kind || '') + ' · ' + fmtTime(x.at)));
      b.addEventListener('click', function () {
        go(x.kind === 'raw' ? ('#/archive/raw/' + x.id) : ('#/archive/' + (x.kind === 'event' ? 'event/' : (x.kind === 'person' ? 'person/' : 'document/')) + x.id));
      });
      li.appendChild(b);
      local.appendChild(li);
    });
    box.appendChild(local);
  }


  // ---------------- 绑定 ----------------
  Object.keys(NAVBTN).forEach(function (k) {
    $(NAVBTN[k]).addEventListener('click', function () {
      go('#/' + k);
    });
  });
  window.addEventListener('hashchange', route);
  // 恢复联网就自动补传本机队列（有密钥才补，没密钥只更新角标）
  window.addEventListener('online', function () { if (activeKey) flushQueue(); else updateQueueBadge(); });
  $('saveKey').addEventListener('click', connect);
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); connect(); } });
  $('content').addEventListener('input', function () { count(); saveDraft(); recordState(); });
  $('assistantInput').addEventListener('input', count);
  $('send').addEventListener('click', send);
  $('refreshRecent').addEventListener('click', loadRecent);
  var allRaw = $('allRaw');
  if (allRaw) allRaw.addEventListener('click', function () { go('#/archive/raw'); });
  $('assistantSend').addEventListener('click', function () { assistantSend(false); });
  $('assistantStop').addEventListener('click', assistantStop);
  $('clearChat').addEventListener('click', clearChat);
  $('assistantModelChip').addEventListener('click', function () { go('#/me/models'); });
  $('assistantConfirm').addEventListener('click', assistantConfirm);
  $('assistantPlanCancel').addEventListener('click', assistantCancelPlan);
  $('modeLight').addEventListener('click', function () { setMode('light'); });
  $('modeDeep').addEventListener('click', function () { setMode('deep'); });
  Array.prototype.forEach.call(document.querySelectorAll('#chatEmpty .ex'), function (b) {
    b.addEventListener('click', function () {
      $('assistantInput').value = b.getAttribute('data-q') || '';
      count();
      try { $('assistantInput').focus(); } catch (e) {}
    });
  });
  $('assistantChat').addEventListener('scroll', function () {
    if (Math.abs(this.scrollTop - lastAutoTop) > 2) userScrolled = true;
  });
  $('clearKey').addEventListener('click', function () {
    if (!window.confirm('清除这台设备上的访问密钥？云端数据不受影响，下次打开需要重新输入密钥。')) return;
    storeClear();
    activeKey = '';
    setConn(false, '未连接');
    $('key').value = '';
    showSetup('已清除本机密钥。');
  });
  $('assistantInput').addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); assistantSend(); }
  });

  activeKey = storeGet();
  if (activeKey) {
    setConn(false, '连接中');
    api('/m/api/ping').then(function () {
      setConn(true, '已连接');
      showApp();
      route();
      loadAssistantInfo();
      restoreChat();
      updateQueueBadge();
    }).catch(function () {
      setConn(false, '未连接');
      showSetup('');
    });
  } else {
    setConn(false, '未连接');
    showSetup('');
  }
  try {
    var d0 = localStorage.getItem(pendingDraftKey);
    if (d0) { $('content').value = d0; setMsg('writeMsg', '已恢复上次未成功保存的内容。', ''); recordState(); }
  } catch (e) {}
  try { setMode(localStorage.getItem('lifeos_mode_v1') === 'deep' ? 'deep' : 'light'); }
  catch (e) { setMode('light'); }
  count();
  chatToggleEmpty();
})();
</script>
</body>
</html>`;

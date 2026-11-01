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
<link rel="manifest" href="/m/manifest.webmanifest">
<link rel="apple-touch-icon" href="/m/icon.svg">
<title>LifeOS</title>
<style>
:root{
  color-scheme:light dark;
  --bg:#f5f5f7;--card:#ffffff;--text:#111827;--muted:#6b7280;--faint:#9ca3af;
  --line:#e5e7eb;--line2:#d1d5db;--ink:#111827;--ink2:#374151;
  --ok:#047857;--err:#b91c1c;--warn:#92400e;--soft:#f3f4f6;--chip:#eceef2
}
@media (prefers-color-scheme:dark){:root{
  --bg:#0b0d12;--card:#15181f;--text:#e8eaed;--muted:#9aa2af;--faint:#6b7280;
  --line:#242832;--line2:#2f3542;--ink:#e8eaed;--ink2:#c7ccd6;
  --ok:#34d399;--err:#f87171;--warn:#fbbf24;--soft:#1a1e27;--chip:#242935
}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;padding:0;background:var(--bg);color:var(--text)}
body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;font-size:17px;line-height:1.55;-webkit-text-size-adjust:100%}
.shell{min-height:100dvh;display:flex;flex-direction:column}
.wrap{flex:1;width:100%;max-width:760px;margin:0 auto;padding:14px 16px calc(84px + env(safe-area-inset-bottom))}
@media (min-width:1080px){.wrap{max-width:860px;padding-top:22px}}
header.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 2px 2px}
.brand{font-size:22px;font-weight:760;letter-spacing:.2px}
.sub{font-size:12.5px;color:var(--muted);margin-top:1px}
.pill{font-size:12px;line-height:1;padding:7px 10px;border-radius:999px;background:var(--chip);color:var(--ink2);white-space:nowrap}
.pill.ok{background:rgba(4,120,87,.12);color:var(--ok)}
.pill.err{background:rgba(185,28,28,.1);color:var(--err)}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;margin:12px 0;box-shadow:0 1px 2px rgba(16,24,40,.04)}
h1{font-size:20px;line-height:1.3;margin:0 0 6px;font-weight:700}
h2{font-size:15px;margin:16px 0 6px;font-weight:680;color:var(--ink)}
h3{font-size:14px;margin:12px 0 4px;font-weight:650;color:var(--ink2)}
p{margin:8px 0}
.hint{font-size:13px;color:var(--muted);line-height:1.5}
.note{font-size:12.5px;color:var(--faint);line-height:1.5;margin-top:8px}
.msg{min-height:22px;font-size:14px;margin:8px 0 0;color:var(--muted)}
.msg.ok{color:var(--ok)}.msg.err{color:var(--err)}
textarea{width:100%;min-height:132px;resize:vertical;border:1px solid var(--line2);border-radius:14px;background:var(--bg);color:var(--text);padding:12px;font:inherit;font-size:17px;line-height:1.55;outline:none}
textarea:focus{border-color:var(--ink);box-shadow:0 0 0 3px rgba(17,24,39,.08)}
input[type=text],input[type=search],input[type=number]{width:100%;min-height:44px;border:1px solid var(--line2);border-radius:12px;background:var(--bg);color:var(--text);padding:0 12px;font:inherit;font-size:16px;outline:none}
input:focus{border-color:var(--ink);box-shadow:0 0 0 3px rgba(17,24,39,.08)}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px}
.row.wraprow{flex-wrap:wrap}
button{font:inherit}
.primary{min-height:48px;padding:0 20px;border:0;border-radius:14px;background:var(--ink);color:#fff;font-size:16px;font-weight:650;cursor:pointer;touch-action:manipulation}
.primary:active{background:var(--ink2)}
.primary:disabled{opacity:.5;cursor:default}
.ghost{min-height:44px;padding:0 14px;border:1px solid var(--line2);border-radius:12px;background:var(--card);color:var(--ink);font-size:15px;cursor:pointer;touch-action:manipulation}
.ghost:disabled{opacity:.5}
.link{border:0;background:none;color:var(--muted);text-decoration:underline;padding:8px 0;font-size:14px;cursor:pointer}
.hidden{display:none !important}
.keyrow{display:flex;gap:8px;align-items:stretch;margin-top:10px}
.chip{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:4px 9px;border-radius:999px;background:var(--chip);color:var(--ink2);white-space:nowrap}
.chip.confirmed{background:rgba(4,120,87,.12);color:var(--ok)}
.chip.draft,.chip.pending_review{background:rgba(146,64,14,.12);color:var(--warn)}
.chip.incomplete{background:var(--chip);color:var(--muted)}
.chip.conflict{background:rgba(185,28,28,.1);color:var(--err)}
.chip.free{background:rgba(4,120,87,.12);color:var(--ok)}
.chip.paid{background:rgba(146,64,14,.12);color:var(--warn)}
.chip.unknown{background:var(--chip);color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.list{margin:8px 0 0;padding:0;list-style:none}
.list li{border-top:1px solid var(--line);padding:11px 0}
.list li:first-child{border-top:0}
.item{display:flex;flex-direction:column;gap:4px;width:100%;text-align:left;background:none;border:0;padding:0;color:inherit;cursor:pointer;font:inherit}
.item .t{font-size:16px;font-weight:600;line-height:1.4}
.item .d{font-size:13px;color:var(--muted);line-height:1.5}
.item .id{font-size:11.5px;color:var(--faint);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
button.item:hover .t{text-decoration:underline}
.meta{font-size:12.5px;color:var(--muted);margin-top:8px;white-space:pre-wrap;line-height:1.55}
.result{white-space:pre-wrap;border:1px dashed var(--line2);border-radius:12px;padding:11px;font-size:13.5px;margin-top:10px;background:var(--bg);line-height:1.6}
details.sec{border-top:1px solid var(--line);padding-top:2px;margin-top:8px}
details.sec summary{font-size:14px;color:var(--muted);padding:6px 0;cursor:pointer}
.sec-body{white-space:pre-wrap;font-size:14px;line-height:1.6;color:var(--muted);margin:2px 0 6px;word-break:break-word}
/* 聊天 */
.chat{display:flex;flex-direction:column;gap:9px;margin:10px 0 12px;max-height:46vh;overflow:auto;padding:2px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.chat .msg{flex:0 0 auto;max-width:94%;padding:10px 12px;border-radius:14px;white-space:pre-wrap;font-size:15px;line-height:1.55;word-break:break-word;overflow-wrap:anywhere}
.chat .msg.user{align-self:flex-end;background:var(--ink);color:#fff}
.chat .msg.assistant{align-self:flex-start;border:1px solid var(--line);background:var(--card)}
.chat .msg .lead{font-size:17px;font-weight:650;line-height:1.65}
.chat .msg.user .lead{font-weight:500}
.chat .msg .meta{font-size:11.5px;color:var(--muted);margin-top:6px;white-space:pre-wrap}
.chat .msg.user .meta{color:#c7ccd6}
.chat details.sec{border-top:1px solid var(--line);margin-top:8px}
.chat .source{font-size:12px;margin:5px 0}
.chat .src-name{font-size:14px;color:var(--text);word-break:break-word}
.chat .src-meta{font-size:12px;color:var(--muted);margin-top:2px;word-break:break-word}
.plan{white-space:pre-wrap;font-size:13.5px;line-height:1.6;color:var(--text)}
#assistantPlanText{max-height:30vh;overflow:auto;-webkit-overflow-scrolling:touch}
.budget{display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap}
.budget label{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted)}
.budget input{width:96px}
.plan-actions{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}
/* 分段控件 */
.seg{display:flex;gap:6px;margin:10px 0 2px;overflow-x:auto;padding-bottom:2px;-webkit-overflow-scrolling:touch}
.seg button{flex:0 0 auto;min-height:36px;padding:0 13px;border:1px solid var(--line2);border-radius:999px;background:var(--card);color:var(--muted);font-size:14px;cursor:pointer}
.seg button.on{background:var(--ink);border-color:var(--ink);color:#fff;font-weight:620}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:10px;margin-top:10px}
.stat{border:1px solid var(--line);border-radius:14px;padding:11px 12px;background:var(--bg)}
.stat .k{font-size:12px;color:var(--muted)}
.stat .v{font-size:19px;font-weight:700;margin-top:2px;letter-spacing:.2px}
.bar{height:6px;border-radius:999px;background:var(--line);overflow:hidden;margin-top:7px}
.bar i{display:block;height:100%;background:var(--ink)}
.empty{padding:22px 10px;text-align:center;color:var(--faint);font-size:14px}
/* 档案库四层入口 / 阅读 / 待确认 / 模型表 */
.rowbtn{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;width:100%;text-align:left;border:0;border-top:1px solid var(--line);background:none;color:inherit;padding:14px 2px;cursor:pointer;font:inherit}
.rowbtn:hover{background:var(--soft)}
.rb-t{font-size:17px;font-weight:650;flex:1 1 auto}
.rb-n{font-size:15px;color:var(--muted);font-variant-numeric:tabular-nums}
.rb-d{flex:1 0 100%;font-size:13px;color:var(--muted);line-height:1.5}
.rawtext{white-space:pre-wrap;font-size:18px;line-height:1.75;margin:10px 0;word-break:break-word}
.reader{margin:10px 0;padding:14px;border:1px solid var(--line);border-radius:14px;background:var(--card)}
.reader-body{white-space:pre-wrap;font-size:16.5px;line-height:1.85;word-break:break-word;overflow-wrap:anywhere}
@media (min-width:1080px){.reader-body{font-size:17px;line-height:1.9}}
/* 使用手册：黑白灰、无卡片瀑布流，只做可读性 */
.md{font-size:16.5px;line-height:1.85;word-break:break-word;overflow-wrap:anywhere}
.md p{margin:10px 0}
.md .md-h{margin:16px 0 6px;font-size:16px;font-weight:700;color:var(--ink)}
.md .md-list{margin:8px 0 8px 20px;padding:0}
.md .md-list li{margin:5px 0;line-height:1.7}
.md .md-rule{height:1px;background:var(--line);margin:16px 0}
.md .md-raw{white-space:pre-wrap;font-size:14px;color:var(--muted);margin:6px 0}
.md code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:1px 5px}
.md b{font-weight:700}
@media (min-width:1080px){.md{font-size:17px;line-height:1.9}}
.rv{border:1px solid var(--line);border-radius:16px;padding:14px;margin:12px 0;background:var(--card)}
.rv-h{font-size:13px;color:var(--muted);margin-bottom:6px}
.rv-raw{white-space:pre-wrap;font-size:16.5px;line-height:1.7;border-left:3px solid var(--line2);padding-left:10px;word-break:break-word}
.rv-sug{white-space:pre-wrap;font-size:14.5px;line-height:1.6;margin-top:10px;background:var(--soft);border-radius:12px;padding:10px}
.mt{margin-top:6px}
.mt-row{display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--line);font-size:14.5px}
.mt-head{font-size:12.5px;color:var(--muted);border-top:0;padding-bottom:2px}
.mt-name{font-weight:600;word-break:break-word}
.mt-q{color:var(--muted);text-align:right;font-size:13px;word-break:break-word}
.statline{margin:10px 0}
.guide{border:1px solid var(--line2);border-radius:16px;padding:14px;margin:12px 0;background:var(--bg)}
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
<h1>记一笔</h1>
<p class="hint">想到就写。点保存就立刻进云端，原话不需要确认，也不用先选分类。</p>
<textarea id="content" maxlength="10000" placeholder="今天发生了什么？一个想法、一件事、一个待办都可以。" enterkeyhint="return"></textarea>
<div class="row">
<span id="count" class="hint">0 / 10000</span>
<button id="send" class="primary" type="button">保存到云端</button>
</div>
<p id="writeMsg" class="msg"></p>
<p id="queueBadge" class="msg err hidden"></p>
<div id="lastResult" class="result hidden"></div>
<h2>最近记录</h2>
<p class="hint">三个状态是分开的：原话已保存、AI 整理进度、是否需要你定夺。原话永远不需要审批。</p>
<ul id="recentList" class="list"></ul>
<p id="recentMsg" class="msg"></p>
<button id="refreshRecent" class="ghost" type="button" style="margin-top:8px">刷新列表</button>
</section>

<!-- AI 助理 -->
<section id="panelAssistant" class="card hidden">
<h1>AI 助理</h1>
<p class="hint">轻量：日常快问快答，优先免费模型。深度：通用助理，能答通用问题，也能读档案、按授权执行操作。</p>
<div class="seg" role="tablist" aria-label="助理模式">
<button id="modeLight" class="on" type="button" role="tab">轻量</button>
<button id="modeDeep" type="button" role="tab">深度</button>
</div>
<p id="modeHint" class="hint">轻量：日常提问、简单事实、短总结。优先免费模型，必要时才兜底。</p>
<div id="assistantChat" class="chat"></div>
<textarea id="assistantInput" maxlength="2000" placeholder="例如：我曾经在哪些单位工作过？" enterkeyhint="send"></textarea>
<div class="row">
<span id="acount" class="hint">0 / 2000</span>
<button id="assistantSend" class="primary" type="button">发送</button>
</div>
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
<details class="sec"><summary>查看历史对话</summary><ul id="assistantHistory" class="list"></ul></details>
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
</section>

<footer class="foot">
<button id="clearKey" class="link" type="button">清除本机密钥</button>
<div class="hint">iPhone：Safari → 分享 → 添加到主屏幕</div>
</footer>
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
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function setConn(ok, text) {
    var e = $('conn');
    e.textContent = text;
    e.className = 'pill' + (ok ? ' ok' : (text === '未连接' || text === '连接失败' ? ' err' : ''));
  }
  function setMsg(id, text, kind) {
    var e = $(id);
    e.textContent = text || '';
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
    return fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body })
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

  function send() {
    var content = $('content').value.trim();
    if (!content) { setMsg('writeMsg', '写点什么再提交。', 'err'); return; }
    $('send').disabled = true;
    setMsg('writeMsg', '保存中…', '');
    $('lastResult').classList.add('hidden');
    api('/m/api/inbox', {
      method: 'POST',
      body: JSON.stringify({ content: content, created_at: new Date().toISOString() })
    }).then(function (d) {
      // 是否保存成功以服务端返回的 inbox_id 为准，不能只靠前端提示。
      var saved = !!d.inbox_id;
      var box = $('lastResult');
      if (saved) {
        box.textContent = '原话已保存' + (d.duplicate ? '（内容与之前一条相同，未重复记录）' : '') +
          '\n编号：' + d.inbox_id +
          '\n保存状态：' + (d.raw_state_label || '原话已在云端保存') +
          '\nAI 整理：' + (d.organize_state === 'waiting_model' ? '等服务端配置模型' : '稍后自动整理（每 10 分钟一小批）') +
          '\n需要确认：' + (d.needs_user_action ? '有' : '不需要——原话不用审批');
        box.classList.remove('hidden');
        setMsg('writeMsg', '已保存。想再看它就在档案库「我的原话」里。', 'ok');
        var row = el('div', 'row wraprow');
        var goIt = el('button', 'link', '去看这条原话');
        goIt.type = 'button';
        goIt.addEventListener('click', function () { go('#/archive/raw/' + d.inbox_id); });
        row.appendChild(goIt);
        var goAll = el('button', 'link', '我的原话列表');
        goAll.type = 'button';
        goAll.addEventListener('click', function () { go('#/archive/raw'); });
        row.appendChild(goAll);
        box.appendChild(row);
        $('content').value = '';
        clearDraft();
        count();
        loadRecent();
      } else {
        box.textContent = '服务端没有返回记录编号，因此不能算保存成功。';
        box.classList.remove('hidden');
        var n1 = enqueueOffline(content, '服务端未确认');
        setMsg('writeMsg', '没有保存成功，内容已进本机待同步队列（当前 ' + n1 + ' 条），联网后可自动补传。', 'err');
        saveDraft();
      }
    }).catch(function (e) {
      if (e.message !== 'unauthorized') {
        var n2 = enqueueOffline(content, e.message);
        setMsg('writeMsg', '保存失败：' + e.message + '。内容已存入本机待同步队列（当前 ' + n2 + ' 条），不是已保存。', 'err');
        $('content').value = '';
        clearDraft();
        count();
        saveDraft();
      }
    }).finally(function () { $('send').disabled = false; updateQueueBadge(); });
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
        b.appendChild(el('div', 't', r.inbox_id));
        var chips = el('div', 'chips');
        chips.appendChild(el('span', 'chip ' + (r.sync_state === 'saved' ? 'confirmed' : 'conflict'), r.sync_label || '已在云端'));
        chips.appendChild(el('span', 'chip ' + (r.organize_state === 'done' ? 'confirmed' : 'incomplete'), r.organize_label || '待整理'));
        if (r.confirm_state === 'awaiting_user') chips.appendChild(el('span', 'chip pending_review', r.confirm_label || 'AI 建议待你定夺'));
        b.appendChild(chips);
        b.appendChild(el('div', 'd', '来源 ' + (r.source_platform || '未知') + ' · 接收 ' + (r.received_at || '') +
          (r.linked_entity_id ? (' · 生成档案 ' + r.linked_entity_id) : '')));
        if (r.error) b.appendChild(el('div', 'd', '失败原因：' + r.error));
        b.addEventListener('click', function () { go('#/archive/raw/' + r.inbox_id); });
        li.appendChild(b);
        if (r.organize_state === 'pending' || r.organize_state === 'failed' || r.organize_state === 'waiting_model') {
          var bt = el('button', 'ghost', '重新排队整理');
          bt.type = 'button';
          bt.style.marginTop = '6px';
          bt.addEventListener('click', function (ev) {
            ev.stopPropagation();
            bt.disabled = true;
            api('/m/api/sync/retry', { method: 'POST', body: JSON.stringify({ inbox_id: r.inbox_id }) })
              .then(function () { setMsg('recentMsg', '已重新排队，等待云端整理。', 'ok'); loadRecent(); })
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
  function assistantAppend(role, payload) {
    var chat = $('assistantChat');
    var item = el('div', 'msg ' + (role === 'user' ? 'user' : 'assistant'));
    item.appendChild(el('div', 'lead', (payload && payload.text) || ''));
    if (role === 'user') lastUserEl = item;
    if (role !== 'user' && payload) {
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
    }
    chat.appendChild(item);
    while (chat.children.length > 24) chat.removeChild(chat.firstChild);
    if (userScrolled) return;
    if (role === 'user') chatAnchor(item);
    else if (lastUserEl) chatAnchor(lastUserEl);
  }
  function fmtMoney(x) { return (Math.round(Number(x || 0) * 10000) / 10000).toFixed(4); }
  function assistantMeta(d) {
    var parts = [];
    parts.push('模式 ' + (assistantMode === 'deep' ? '深度' : '轻量'));
    if (d.level) parts.push('级别 ' + d.level);
    if (d.model) {
      var mm = d.model.display || d.model.priced_as || d.model;
      parts.push('实际模型 ' + mm + (d.free ? '（免费）' : (d.cost && d.cost.cny ? '（付费）' : '')));
    }
    if (d.task_id) parts.push('Task ' + d.task_id);
    if (d.confidence) parts.push('置信 ' + d.confidence);
    if (d.fell_back) parts.push('免费池未成功，已兜底');
    if (d.cost) {
      parts.push('预算 ¥' + fmtMoney(d.cost.budget_cny || d.cost.auto_limit_cny) + '；实际 ¥' + fmtMoney(d.cost.spent_cny != null ? d.cost.spent_cny : d.cost.cny));
      if (d.usage) parts.push('调用 ' + (d.usage.calls || 0) + ' 次；输入 ' + (d.usage.prompt_tokens || 0) + '；输出 ' + (d.usage.completion_tokens || 0) + ' tokens');
      if (d.cost.estimated || d.cost.basis === 'estimated') parts.push('费用含估算');
      if (d.cost.basis === 'free') parts.push('免费模型，零费用');
    }
    return parts.join('；');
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
      '级别：' + d.level + '（' + (d.task_type || '') + '）',
      '数据范围：' + ((d.data_scope || []).join('、') || '云端档案'),
      '计划：读取云端统计、年度时间线、人物与关系、文档正文与索引、证据、缺口与审核状态；复杂任务分两步分析。',
      '模型：' + (est.model_display || model.display || '未识别') +
        '（配置 ' + (est.model_requested || model.requested || 'unset') +
        ' → 计价 ' + (est.model_priced_as || model.priced_as || 'deepseek-flash') + '）',
      '价格时段：' + (est.peak ? '高峰' : '非高峰'),
      '预计调用：' + (est.calls || 0) + ' 次',
      '预计 Tokens：输入约 ' + (est.input_tokens || 0) + '；输出约 ' + (est.output_tokens || 0),
      '预计费用：USD ' + fmtMoney(est.usd_low) + '–' + fmtMoney(est.usd_high) +
        '；CNY ¥' + fmtMoney(est.cny_low) + '–¥' + fmtMoney(est.cny_high),
      '预算默认：¥' + fmtMoney(d.budget_default_cny) + '（可调 ' + d.budget_min_cny + '–' + d.budget_max_cny + '）',
      '价格来源：' + (est.price_source || '') + '（访问 ' + (est.price_accessed || '') + '）',
      '汇率：1 USD ≈ ' + (est.fx_rate || '') + ' CNY（' + (est.fx_source || '') + '，更新 ' + (est.fx_updated || '') + '）',
      '数据修改：不会；本任务只读分析。',
      '说明：' + (est.note || '估算不是实际费用。')
    ];
    $('assistantPlanText').textContent = lines.join('\n');
    $('assistantBudget').value = d.budget_default_cny;
    $('assistantBudget').min = d.budget_min_cny;
    $('assistantBudget').max = d.budget_max_cny;
    $('assistantPlan').classList.remove('hidden');
    currentPlan = d;
    try { $('assistantPlan').scrollIntoView({ block: 'nearest' }); } catch (e) { $('assistantPlan').scrollIntoView(); }
  }
  function assistantSend(authorized) {
    if (currentPlan) { setMsg('assistantMsg', '请先确认执行或取消当前任务计划。', 'err'); return; }
    var q = $('assistantInput').value.trim();
    if (!q) { setMsg('assistantMsg', '请输入问题。', 'err'); return; }
    userScrolled = false;
    assistantHistory.push({ role: 'user', content: q });
    assistantAppend('user', { text: q });
    pushHistory('user', q);
    $('assistantInput').value = '';
    count();
    $('assistantSend').disabled = true;
    try { localStorage.setItem('lifeos_last_question_v1', JSON.stringify({ q: q, mode: assistantMode })); } catch (e) {}
    setMsg('assistantMsg', assistantMode === 'deep' ? '深度模式：判断任务、执行工具、合成回答…' : '轻量模式：快速检索并归纳…', '');
    api('/m/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({
        question: q, history: assistantHistory.slice(-6), mode: assistantMode, authorized: authorized === true
      })
    }).then(function (d) {
      if (d.needs_confirmation) {
        renderPlan(d);
        setMsg('assistantMsg', d.escalation_reason ? ('需要更多调用：' + d.escalation_reason) : '请核对计划与预算；确认后才会调用模型。', '');
      } else if (d.ok === false) {
        assistantAppend('assistant', { text: d.user_message || ('模型调用失败：' + (d.code || '未知原因')) });
        setMsg('assistantMsg', d.user_message || ('调用失败：' + (d.code || '未知')), 'err');
        $('assistantInput').value = q;
      } else {
        var text = d.answer || '本次未生成答案。';
        assistantAppend('assistant', answerPayload(d));
        assistantHistory.push({ role: 'assistant', content: text });
        pushHistory('assistant', text);
        if ((d.actions_done || []).length) setMsg('assistantMsg', '已真实执行：' + d.actions_done.join('、') + '。', 'ok');
        else if (d.needs_authorization) setMsg('assistantMsg', '这一步需要你的授权才会改动档案。', '');
        else setMsg('assistantMsg', (d.usage && d.usage.calls) ? '已给出结论；实际用量见气泡下方。' : '快速回答完成。', 'ok');
      }
    }).catch(function (e) {
      if (e.message !== 'unauthorized') {
        setMsg('assistantMsg', '请求失败：' + e.message + '。问题已放回输入框，可直接重试。', 'err');
        $('assistantInput').value = q;
      }
    }).finally(function () { $('assistantSend').disabled = false; });
  }
  function assistantConfirm() {
    if (!currentPlan) return;
    var p = currentPlan;
    if (p.kind === 'deep_tools' || (p.task_type === undefined && p.tools_planned)) {
      // 深度模式的付费确认：重新发一次带 authorized 的消息，才真正调用付费模型。
      $('assistantConfirm').disabled = true;
      setMsg('assistantMsg', '已授权，正在用付费模型执行…', '');
      var q = p.question;
      $('assistantPlan').classList.add('hidden');
      currentPlan = null;
      $('assistantSend').disabled = true;
      api('/m/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ question: q, history: assistantHistory.slice(-6), mode: 'deep', authorized: true })
      }).then(function (d) {
        var text = d.answer || d.user_message || '本次未生成答案。';
        assistantAppend('assistant', d.ok === false ? { text: text } : answerPayload(d));
        assistantHistory.push({ role: 'assistant', content: text });
        pushHistory('assistant', text);
        setMsg('assistantMsg', d.ok === false ? '仍未成功：' + (d.code || '') : '完成。实际费用见气泡下方。', d.ok === false ? 'err' : 'ok');
      }).catch(function (e) {
        if (e.message !== 'unauthorized') setMsg('assistantMsg', '执行失败：' + e.message, 'err');
      }).finally(function () { $('assistantSend').disabled = false; });
      return;
    }
    var budget = parseFloat($('assistantBudget').value);
    if (!isFinite(budget) || budget < currentPlan.budget_min_cny || budget > currentPlan.budget_max_cny) {
      setMsg('assistantMsg', '预算需在 ' + currentPlan.budget_min_cny + '–' + currentPlan.budget_max_cny + ' CNY 之间。', 'err');
      return;
    }
    $('assistantConfirm').disabled = true;
    $('assistantPlanCancel').disabled = true;
    setMsg('assistantMsg', '执行中…达到预算会停止新的模型调用。', '');
    api('/m/api/assistant/execute', {
      method: 'POST',
      body: JSON.stringify({ plan_id: currentPlan.plan_id, budget_cny: budget, confirm: true })
    }).then(function (d) {
      var text = d.answer || (d.canceled ? '任务已取消。' :
        d.stopped_reason === 'budget' ? '预算不足，已停止新的模型调用；已完成部分见上方。' : '本次未生成答案。');
      assistantAppend('assistant', answerPayload(d));
      assistantHistory.push({ role: 'assistant', content: text });
      pushHistory('assistant', text);
      if (d.status === 'completed') setMsg('assistantMsg', '完成。实际费用见气泡下方。', 'ok');
      else setMsg('assistantMsg', '状态：' + (d.status || 'partial') + (d.stopped_reason ? ('；原因：' + d.stopped_reason) : '') + '。', 'err');
      $('assistantPlan').classList.add('hidden');
      currentPlan = null;
    }).catch(function (e) {
      if (e.message !== 'unauthorized') setMsg('assistantMsg', '执行失败：' + e.message + '（计划仍在，可调整预算或取消）', 'err');
    }).finally(function () {
      $('assistantConfirm').disabled = false;
      $('assistantPlanCancel').disabled = false;
    });
  }
  function assistantCancelPlan() {
    if (!currentPlan) return;
    var pid = currentPlan.plan_id;
    setMsg('assistantMsg', '取消中…', '');
    api('/m/api/assistant/cancel', { method: 'POST', body: JSON.stringify({ plan_id: pid }) })
      .then(function () {
        $('assistantPlan').classList.add('hidden');
        currentPlan = null;
        setMsg('assistantMsg', '已取消；不会继续新的模型调用。', 'ok');
      })
      .catch(function (e) {
        if (e.message !== 'unauthorized') setMsg('assistantMsg', '取消失败：' + e.message, 'err');
      });
  }
  function setMode(m) {
    assistantMode = m;
    $('modeLight').classList.toggle('on', m === 'light');
    $('modeDeep').classList.toggle('on', m === 'deep');
    $('modeHint').textContent = m === 'deep'
      ? '深度：通用助理。通用问题直接答；涉及档案时真实检索；保存/确认可在授权后执行。有免费模型时不花钱，只有付费通道会先问一次。'
      : '轻量：日常快问快答。优先免费模型，不读档案的通用问题走快速通道。';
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
    if (top === 'search') return archSearch(body);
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
      var rb = el('button', 'ghost', '搜索全部资料');
      rb.type = 'button';
      rb.addEventListener('click', function () { go('#/archive/search'); });
      quick.appendChild(rb);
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
    loading(body);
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
    var filters = el('div', 'row wraprow');
    var yi = el('input');
    yi.type = 'search';
    yi.placeholder = '年份，例如 2021';
    yi.style.maxWidth = '120px';
    var ki = el('input');
    ki.type = 'search';
    ki.placeholder = '关键词';
    var ci = el('input');
    ci.type = 'search';
    ci.placeholder = '类别';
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
          b.appendChild(el('div', 't', (e.date || '时间待补') + '　' + e.title));
          b.appendChild(el('div', 'd', String(e.excerpt || '').slice(0, 120)));
          var chips = el('div', 'chips');
          chips.appendChild(credChip(e.cred_state, e.cred_label));
          if (e.date_precision && e.date_precision !== 'day') chips.appendChild(el('span', 'chip incomplete', '精度 ' + e.date_precision));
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
      if (e.date_precision) chips.appendChild(el('span', 'chip unknown', '时间精度 ' + e.date_precision));
      box.appendChild(chips);
      box.appendChild(el('div', 'meta', (e.date || '时间待补') + ' · ' + (e.category || '未分类') + ' · ' + (e.life_stage || '') +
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
    loading(body);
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
  function archSearch(body) {
    var box = el('div');
    box.appendChild(el('h1', null, '搜索全部资料'));
    box.appendChild(el('p', 'hint', '一次搜遍：我的原话、原始资料、事件与人物、证据、分析结果与冲突。'));
    var inp = el('input');
    inp.type = 'search';
    inp.placeholder = '输入关键词，例如 2021 考试 / 母亲 / 文化宫 / 青羊';
    box.appendChild(inp);
    var out = el('div');
    box.appendChild(out);
    body.appendChild(box);
    var timer = null;
    function run() {
      var q = inp.value.trim();
      if (q.length < 1) { out.textContent = ''; return; }
      out.textContent = '';
      out.appendChild(emptyBox('搜索中…'));
      api('/m/api/archive/search-all?q=' + encodeURIComponent(q)).then(function (d) {
        out.textContent = '';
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
            b.appendChild(el('div', 'd', [x.date, x.snippet].filter(Boolean).join(' · ')));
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
        if (!found) out.appendChild(emptyBox('云端资料里搜不到这个词。找不到不等于没发生，只代表还没整理进云端。'));
        out.appendChild(el('p', 'note', (d.note || '') + (d.took_ms ? (' 本次检索 ' + d.took_ms + 'ms') : '')));
      }).catch(function (e) { out.textContent = ''; out.appendChild(emptyBox('搜索失败：' + e.message)); });
    }
    inp.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 400); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { clearTimeout(timer); run(); } });
    var last = lsGet('lifeos_last_query_v1');
    if (last && last.q) {
      var lr = el('p', 'hint');
      var lb = el('button', 'link', '上次搜的是「' + last.q + '」，再看一次');
      lb.type = 'button';
      lb.addEventListener('click', function () { inp.value = last.q; run(); });
      lr.appendChild(lb);
      box.insertBefore(lr, out);
    }
    try { inp.focus(); } catch (e) {}
  }

  function archRecentView(body) {
    loading(body);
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

  // 极简 Markdown 行内渲染：只支持 **加粗** 与 反引号代码，只建节点不拼 HTML。
  // 这里刻意不写反引号字符本身——整份页面在模板字符串里，反引号会截断它。
  function inlineInto(node, text) {
    var BT = String.fromCharCode(96);
    var s = String(text), i = 0;
    function put(t) { if (t) node.appendChild(document.createTextNode(t)); }
    while (i < s.length) {
      var star = s.indexOf('**', i);
      var tick = s.indexOf(BT, i);
      if (star < 0 && tick < 0) { put(s.slice(i)); break; }
      var isStar = star >= 0 && (tick < 0 || star <= tick);
      var at = isStar ? star : tick;
      var openLen = isStar ? 2 : 1;
      var closer = isStar ? '**' : BT;
      put(s.slice(i, at));
      var close = s.indexOf(closer, at + openLen);
      if (close < 0) { put(closer); i = at + openLen; continue; }
      var inner = s.slice(at + openLen, close);
      node.appendChild(isStar ? el('b', null, inner) : el('code', null, inner));
      i = close + openLen;
    }
    return node;
  }

  function mdToNodes(md, host) {
    var lines = String(md || '').split(/\r?\n/);
    var list = null, para = [];
    function flushPara() {
      if (!para.length) return;
      host.appendChild(inlineInto(el('p', null, ''), para.join(' ')));
      para = [];
    }
    function flushList() { if (list && list.childNodes.length) host.appendChild(list); list = null; }
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, '');
      if (!line.trim()) { flushPara(); flushList(); return; }
      var h = line.match(/^(#{2,5})\s+(.+)$/);
      if (h) { flushPara(); flushList(); var lv = Math.min(h[1].length, 4); host.appendChild(el('h' + lv, 'md-h', h[2])); return; }
      if (/^---+$/.test(line.trim())) { flushPara(); flushList(); host.appendChild(el('div', 'md-rule', '')); return; }
      var li = line.match(/^\s*[-*]\s+(.+)$/);
      if (li) { flushPara(); if (!list) { list = el('ul', 'md-list'); host.appendChild(list); } list.appendChild(inlineInto(el('li', null, ''), li[1])); return; }
      var ol = line.match(/^\s*(\d+)[.、]\s+(.+)$/);
      if (ol) { flushPara(); if (!list) { list = el('ol', 'md-list'); host.appendChild(list); } list.appendChild(inlineInto(el('li', null, ''), ol[2])); return; }
      if (/^\s*\|/.test(line)) { flushPara(); flushList(); host.appendChild(el('div', 'md-raw', line)); return; }
      para.push(line.trim());
    });
    flushPara(); flushList();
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
      var search = el('div', 'row wraprow');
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

  function renderMe(parts) {
    var box = $('meBody');
    box.textContent = '';
    loading(box, '读取中…');
    panelTitle('我的');
    if (parts && parts[0] === 'manual') { panelTitle('使用手册'); renderManual(parts[1]); return; }

    var head = el('div');
    box.appendChild(head);

    // 0) 使用与帮助 / 系统与服务（尽量复用已有页面，不做空白页）
    var help = el('div');
    help.appendChild(el('h2', null, '使用与帮助'));
    help.appendChild(el('p', 'hint', '手册与 App 用的是同一份内容：改手册，App 里的文字跟着变。'));
    var hr1 = el('div', 'row wraprow');
    var bManual = el('button', 'primary', '使用手册');
    bManual.type = 'button';
    bManual.addEventListener('click', function () { go('#/me/manual'); });
    hr1.appendChild(bManual);
    var bFaq = el('button', 'ghost', '常见问题与故障处理');
    bFaq.type = 'button';
    bFaq.addEventListener('click', function () { go('#/me/manual/ch7'); });
    hr1.appendChild(bFaq);
    var bStat = el('button', 'ghost', '跳到系统状态');
    bStat.type = 'button';
    bStat.addEventListener('click', function () {
      var t = $('secStatus'); if (t) { try { t.scrollIntoView({ block: 'start' }); } catch (e) { } }
    });
    hr1.appendChild(bStat);
    help.appendChild(hr1);

    help.appendChild(el('h2', null, '系统与服务'));
    var hr2 = el('div', 'row wraprow');
    [['跳到模型与额度', 'secModels'], ['数据与隐私（手册）', null, '#/me/manual/ch6'],
      ['客户端与权限（手册）', null, '#/me/manual/ch6'], ['关于 LifeOS', null, '#/me/manual/preface']]
      .forEach(function (x) {
        var b = el('button', 'ghost', x[0]);
        b.type = 'button';
        if (x[1]) b.addEventListener('click', function () { var t = $(x[1]); if (t) { try { t.scrollIntoView({ block: 'start' }); } catch (e) { } } });
        else b.addEventListener('click', function () { go(x[2]); });
        hr2.appendChild(b);
      });
    help.appendChild(hr2);
    var about = el('p', 'note', '版本信息读取中…');
    help.appendChild(about);
    // /health 是公开信息，用不带密钥的普通请求，避免把本机密钥发到不必要的地方
    function getJSON(u, withKey) {
      return fetch(u, withKey ? { headers: { authorization: 'Bearer ' + activeKey } } : {}).then(function (r) { return r.json(); });
    }
    Promise.all([
      getJSON('/health').catch(function () { return {}; }),
      getJSON('/m/api/manual', true).catch(function () { return {}; })
    ]).then(function (rs) {
      var h = rs[0] || {}, mn = rs[1] || {};
      about.textContent = '关于：LifeOS Cloud ' + (h.version || '版本未知') + '（权威库 ' + (h.service || 'lifeos-mvp') +
        '，D1 ' + ((h.stores && h.stores.d1) ? '正常' : '异常') + '）· 手册版本 ' + (mn.version || '未加载') +
        '，更新于 ' + (mn.updated || '—') + '。本页面文案与手册同源。';
    });
    box.appendChild(help);

    // 1) 系统状态（极简一行 + 可展开）
    var stBox = el('div');
    stBox.id = 'secStatus';
    box.appendChild(stBox);
    api('/m/api/system/checks').then(function (h) {
      var st = el('div', 'statline');
      st.appendChild(el('h2', null, '系统状态'));
      st.appendChild(el('div', 'row wraprow', ''));
      var pills = el('div', 'chips');
      var pick = function (k) { return (h.checks || []).filter(function (c) { return c.key === k; })[0] || {}; };
      [['db', '数据库'], ['kv', '缓存'], ['ai_recent', 'AI 服务'], ['inbox_pending', '同步'], ['awaiting_user', '待确认'], ['assets_not_imported', '数据保护']]
        .forEach(function (p) {
          var c = pick(p[0]);
          var pill = el('span', statePill(c.state || 'ok'), p[1] + '：' + (c.state === 'bad' ? '异常' : (c.count != null && c.count ? c.count : (c.state === 'attention' ? '可补充' : '正常'))));
          pills.appendChild(pill);
        });
      st.appendChild(pills);
      st.appendChild(el('div', 'hint', (h.summary || '') + '　' + (h.safety_note || '')));
      var det = el('details', 'sec');
      det.appendChild(el('summary', null, '技术详情（' + (h.checks || []).length + ' 项检查）'));
      var txt = '';
      (h.checks || []).forEach(function (c) {
        txt += (c.state === 'bad' ? '✗ ' : c.state === 'attention' ? '! ' : '✓ ') + c.label +
          (c.count != null ? ('：' + c.count) : '') + (c.detail ? ('　' + c.detail) : '') + '\n';
      });
      det.appendChild(el('div', 'sec-body', txt));
      st.appendChild(det);
      stBox.appendChild(st);
    }).catch(function (e) {
      stBox.appendChild(el('p', 'msg err', '系统状态读取失败：' + e.message));
    });

    // 2) 模型与额度（三列 + 配置入口）
    var mbox = el('div');
    mbox.id = 'secModels';
    mbox.appendChild(el('h2', null, '模型与额度'));
    mbox.appendChild(el('p', 'hint', '有哪些模型、配好了没有、还剩多少额度。'));
    var mt = el('div', 'mt');
    mbox.appendChild(mt);
    box.appendChild(mbox);
    api('/m/api/models/overview').then(function (d) {
      mt.textContent = '';
      var th = el('div', 'mt-row mt-head');
      th.appendChild(el('span', null, '模型'));
      th.appendChild(el('span', null, '状态'));
      th.appendChild(el('span', null, '额度'));
      mt.appendChild(th);
      (d.models || []).forEach(function (m) {
        var r = el('div', 'mt-row');
        r.appendChild(el('span', 'mt-name', m.name));
        var s = el('span', m.configured ? 'pill ok' : 'pill', m.state_label);
        r.appendChild(s);
        r.appendChild(el('span', 'mt-q', m.quota.text));
        mt.appendChild(r);
        var sub = el('div', 'hint');
        sub.textContent = m.usage_today.label + (m.can_read_archive ? ' · 可读个人档案' : ' · 不读个人档案');
        mt.appendChild(sub);
        if (!m.configured) {
          var g = el('button', 'link', '如何配置 ' + m.provider_name);
          g.type = 'button';
          g.addEventListener('click', function () { showGuide(m.provider); });
          mt.appendChild(g);
        }
      });
      var sum = el('p', 'note');
      sum.textContent = '已配置 ' + d.summary.configured + ' / ' + d.summary.providers + ' 家；其余未配置。' + (d.note || '');
      mt.appendChild(sum);
      function showGuide(provider) {
        var holder = $('guideBox');
        holder.textContent = '';
        api('/m/api/models/guide?provider=' + encodeURIComponent(provider)).then(function (g) {
          var it = (g.guides || [])[0];
          if (!it) { holder.appendChild(el('p', 'msg err', '没有这个提供商的指南。')); return; }
          var card = el('div', 'guide');
          card.appendChild(el('h3', null, it.title + '　' + (it.configured ? '已配置' : '未配置')));
          card.appendChild(el('div', 'hint', it.what));
          card.appendChild(el('div', 'hint', '在 LifeOS 里的用途：' + it.use_in_lifeos));
          card.appendChild(el('div', 'hint', (it.archive_allowed ? '允许读取个人档案' : '不允许读取个人档案') + (it.archive_note ? ('　' + it.archive_note) : '')));
          var lines = [];
          lines.push('需要注册：' + it.conditions.signup);
          lines.push('免费：' + it.conditions.free);
          lines.push('付费：' + it.conditions.paid);
          lines.push('限制：' + it.conditions.limits);
          lines.push('资格要求：' + it.conditions.eligibility);
          lines.push('支付方式：' + it.conditions.card);
          card.appendChild(el('div', 'meta', lines.join('\n')));
          var links = [];
          Object.keys(it.official).forEach(function (k) {
            if (/^https?:/.test(String(it.official[k]))) links.push(k + '：' + it.official[k]);
            else links.push(k + '：' + it.official[k]);
          });
          card.appendChild(el('div', 'sec-body', links.join('\n')));
          card.appendChild(el('h3', null, '配置步骤'));
          card.appendChild(el('div', 'sec-body', (it.steps || []).map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n')));
          card.appendChild(el('div', 'hint', '验证方式：' + (it.verify || '')));
          if (it.missing && it.missing.length) card.appendChild(el('div', 'hint', '当前缺少：' + it.missing.join('、')));
          card.appendChild(el('p', 'note', (g.safety || []).join('\n')));
          holder.appendChild(card);
        }).catch(function (e) { holder.appendChild(el('p', 'msg err', '指南读取失败：' + e.message)); });
        try { holder.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      }
    }).catch(function (e) { mt.appendChild(el('p', 'msg err', '模型状态读取失败：' + e.message)); });

    var guideBox = el('div');
    guideBox.id = 'guideBox';
    box.appendChild(guideBox);

    // 3) 同步与待确认
    var sbox = el('div');
    sbox.appendChild(el('h2', null, '记录与同步'));
    sbox.appendChild(el('div', 'hint', ''));
    // 本机待同步队列：明确区分"已同步 / 待同步 / 同步失败"，不把本机存着说成已上云
    var qbox = el('div', 'sec');
    qbox.appendChild(el('h3', null, '本机待同步'));
    qbox.appendChild(el('p', 'hint', ''));
    var qHint = qbox.querySelector('p');
    qHint.id = 'syncQueueHint';
    var qBtn = el('button', 'ghost', '立即重试补传');
    qBtn.type = 'button';
    qBtn.addEventListener('click', function () {
      qHint.textContent = '补传中…';
      flushQueue(function (r) {
        qHint.textContent = '本次补传成功 ' + (r && r.sent ? r.sent : 0) + ' 条，本机仍剩 ' + ((r && r.left) || 0) + ' 条。' +
          ((r && r.failed) ? '有失败：服务端没确认的一律留在本机，不会假装已保存。' : '');
      });
    });
    qbox.appendChild(qBtn);
    var qClear = el('button', 'link', '这些我反悔了，清空本机队列');
    qClear.type = 'button';
    qClear.addEventListener('click', function () {
      var arr = readQueue();
      if (!arr.length) { qHint.textContent = '本机队列本来就是空的。'; return; }
      if (!window.confirm('确定丢掉本机暂存的 ' + arr.length + ' 条？它们从未进入云端，也不会被 AI 整理。')) return;
      writeQueue([]);
      qHint.textContent = '已清空本机队列（' + arr.length + ' 条从未上云，云端数据未受影响）。';
    });
    qbox.appendChild(qClear);
    sbox.appendChild(qbox);
    updateQueueBadge();
    box.appendChild(sbox);
    api('/m/api/sync/status').then(function (d) {
      var c = d.counts || {};
      sbox.querySelector('.hint').textContent = '已在云端 ' + (c.saved || 0) + ' · 待整理 ' + (c.organize_pending || 0) + ' · 整理失败 ' + (c.organize_failed || 0) + ' · 待你确认 ' + (c.awaiting_user || 0);
      var ul = el('ul', 'list');
      (d.records || []).slice(0, 6).forEach(function (r) {
        var li = el('li');
        var b = el('button', 'item');
        b.type = 'button';
        b.appendChild(el('div', 't', String(r.inbox_id)));
        var chips = el('div', 'chips');
        chips.appendChild(el('span', 'chip ' + (r.sync_state === 'saved' ? 'confirmed' : 'conflict'), r.sync_label));
        chips.appendChild(el('span', 'chip ' + (r.organize_state === 'done' ? 'confirmed' : 'incomplete'), r.organize_label));
        if (r.confirm_state === 'awaiting_user') chips.appendChild(el('span', 'chip pending_review', r.confirm_label));
        b.appendChild(chips);
        b.appendChild(el('div', 'id', (r.received_at || '') + ' · ' + (r.source_platform || '')));
        b.addEventListener('click', function () { go('#/archive/raw/' + r.inbox_id); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      sbox.appendChild(ul);
      if ((d.counts && d.counts.awaiting_user) || (d.counts && d.counts.open_conflicts)) {
        var gv = el('button', 'ghost', '打开待确认队列');
        gv.type = 'button';
        gv.addEventListener('click', function () { go('#/archive/review'); });
        sbox.appendChild(gv);
      }
      sbox.appendChild(el('p', 'note', (d.states_note || '') + ' ' + (d.cron_note || '')));
    }).catch(function () { sbox.appendChild(el('p', 'msg err', '同步状态读取失败。')); });

    // 4) 回顾（手动，不通知）
    var dbox = el('div');
    dbox.appendChild(el('h2', null, '回顾'));
    dbox.appendChild(el('p', 'hint', '只汇总你自己记录的内容，不贴标签，不自动发通知。'));
    var seg = el('div', 'seg');
    var b1 = el('button', 'on', '今天');
    var b2 = el('button', null, '本周');
    b1.type = 'button';
    b2.type = 'button';
    seg.appendChild(b1);
    seg.appendChild(b2);
    dbox.appendChild(seg);
    var dout = el('div');
    dbox.appendChild(dout);
    box.appendChild(dbox);
    function loadDigest(scope, btn) {
      [b1, b2].forEach(function (x) { x.classList.remove('on'); });
      btn.classList.add('on');
      dout.textContent = '';
      dout.appendChild(emptyBox('汇总中…'));
      api('/m/api/archive/digest?scope=' + scope).then(function (d) {
        dout.textContent = '';
        if (!(d.new_raw_notes || []).length && !(d.new_or_edited_archive_rows || []).length) {
          dout.appendChild(emptyBox('这段时间没有新增记录。'));
          return;
        }
        if ((d.new_raw_notes || []).length) {
          dout.appendChild(el('h3', null, '新增原话 ' + d.new_raw_notes.length + ' 条'));
          var ul = el('ul', 'list');
          d.new_raw_notes.forEach(function (x) {
            var li = el('li');
            li.appendChild(el('div', 'd', String(x.excerpt || '')));
            li.appendChild(el('div', 'id', (x.received_at || '') + ' · ' + x.inbox_id));
            ul.appendChild(li);
          });
          dout.appendChild(ul);
        }
        if ((d.new_or_edited_archive_rows || []).length) {
          dout.appendChild(el('h3', null, '云端新增/变动的档案记录 ' + d.new_or_edited_archive_rows.length + ' 条'));
          var ul2 = el('ul', 'list');
          d.new_or_edited_archive_rows.forEach(function (e) {
            var li = el('li');
            var b = el('button', 'item');
            b.type = 'button';
            b.appendChild(el('div', 't', (e.date || '时间待补') + '　' + e.title));
            b.appendChild(el('div', 'd', e.cred_label || ''));
            b.addEventListener('click', function () { go('#/archive/event/' + e.event_id); });
            li.appendChild(b);
            ul2.appendChild(li);
          });
          dout.appendChild(ul2);
        }
        if ((d.theme_counts || []).length) {
          dout.appendChild(el('div', 'hint', '主题分布：' + d.theme_counts.map(function (x) { return x.theme + ' ' + x.n; }).join('、')));
        }
        dout.appendChild(el('div', 'hint', '待确认 ' + (d.pending_confirm || 0) + ' 项 · 冲突 ' + (d.open_conflicts || 0) + ' 项'));
        dout.appendChild(el('p', 'note', d.note || ''));
      }).catch(function () { dout.textContent = ''; dout.appendChild(emptyBox('回顾读取失败。')); });
    }
    b1.addEventListener('click', function () { loadDigest('day', b1); });
    b2.addEventListener('click', function () { loadDigest('week', b2); });
    loadDigest('day', b1);

    // 5) 隐私 + 系统文档
    var pbox = el('div');
    pbox.appendChild(el('h2', null, '隐私'));
    pbox.appendChild(el('p', 'hint', '个人档案正文只发给允许读档案的通道；第三方免费模型即使配了 Key 也拿不到档案，需要显式开启开关才允许它处理通用问题。'));
    var det2 = el('details', 'sec');
    det2.appendChild(el('summary', null, '谁能读你的档案'));
    det2.appendChild(el('div', 'sec-body', ''));
    pbox.appendChild(det2);
    box.appendChild(pbox);
    api('/m/api/ai/status').then(function (s) {
      var txt = '';
      (s.providers || []).forEach(function (p) {
        txt += (p.archive_allowed ? '✓ ' : '✗ ') + p.name + '：' + (p.configured ? '已配置' : '未配置') +
          (p.archive_allowed ? '，允许读档案' : '，不允许读档案') + '\n';
      });
      txt += '\n第三方通道参与通用问题的开关：AI_ALLOW_THIRD_PARTY_GENERAL（默认关闭）。';
      det2.querySelector('.sec-body').textContent = txt;
    }).catch(function () { det2.querySelector('.sec-body').textContent = '状态读取失败。'; });

    var sdoc = el('div');
    sdoc.appendChild(el('h2', null, '系统文档'));
    var sb = el('button', 'ghost', '查看部署/迁移/验收/AI 运行报告');
    sb.type = 'button';
    sb.addEventListener('click', function () { go('#/archive/system'); });
    sdoc.appendChild(sb);
    sdoc.appendChild(el('p', 'note', '这些是系统运行产物，不属于个人档案主体。'));
    box.appendChild(sdoc);

    // 6) 操作记录
    var hbox = el('div');
    hbox.appendChild(el('h2', null, '你的确认与纠正记录'));
    box.appendChild(hbox);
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
      hbox.appendChild(ul);
    }).catch(function () { hbox.appendChild(el('p', 'note', '操作记录读取失败。')); });

    // 7) 个性化
    var kbox = el('div');
    kbox.appendChild(el('h2', null, '你的偏好与原则'));
    box.appendChild(kbox);
    api('/m/api/archive/personalization').then(function (d) {
      var groups = [d.explicit_preferences, d.wide_time_method, d.observed_tendencies];
      groups.forEach(function (g) {
        var items = g.hits || g.items || [];
        kbox.appendChild(el('h3', null, g.label + '（' + items.length + '）'));
        kbox.appendChild(el('div', 'hint', g.note || ''));
        var ul = el('ul', 'list');
        items.slice(0, 8).forEach(function (x) {
          var li = el('li');
          if (!x.title && x.action) {
            li.appendChild(el('div', 'd', (x.action || '') + ' · ' + (x.entity_id || '')));
            li.appendChild(el('div', 'id', x.created_at || ''));
            ul.appendChild(li);
            return;
          }
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', x.title || x.id));
          if (x.excerpt) b.appendChild(el('div', 'd', String(x.excerpt).replace(/\n+/g, ' ').slice(0, 160)));
          b.addEventListener('click', function () { if (x.route) go(x.route); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        if (!items.length) ul.appendChild(el('li', 'empty', '还没有这类内容。'));
        kbox.appendChild(ul);
      });
    }).catch(function () { kbox.appendChild(el('p', 'note', '偏好内容读取失败。')); });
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
  $('content').addEventListener('input', function () { count(); saveDraft(); });
  $('assistantInput').addEventListener('input', count);
  $('send').addEventListener('click', send);
  $('refreshRecent').addEventListener('click', loadRecent);
  $('assistantSend').addEventListener('click', function () { assistantSend(false); });
  $('assistantConfirm').addEventListener('click', assistantConfirm);
  $('assistantPlanCancel').addEventListener('click', assistantCancelPlan);
  $('modeLight').addEventListener('click', function () { setMode('light'); });
  $('modeDeep').addEventListener('click', function () { setMode('deep'); });
  $('assistantChat').addEventListener('scroll', function () {
    if (Math.abs(this.scrollTop - lastAutoTop) > 2) userScrolled = true;
  });
  $('clearKey').addEventListener('click', function () {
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
    if (d0) { $('content').value = d0; setMsg('writeMsg', '已恢复上次未成功保存的内容。', ''); }
  } catch (e) {}
  setMode('light');
  count();
})();
</script>
</body>
</html>`;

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
<p class="hint">原样保存到云端 Inbox，稍后由云端整理。不用先选分类，也不用填一堆字段。</p>
<textarea id="content" maxlength="10000" placeholder="今天发生了什么？一个想法、一件事、一个待办都可以。" enterkeyhint="return"></textarea>
<div class="row">
<span id="count" class="hint">0 / 10000</span>
<button id="send" class="primary" type="button">保存到云端</button>
</div>
<p id="writeMsg" class="msg"></p>
<div id="lastResult" class="result hidden"></div>
<h2>最近记录</h2>
<p class="hint">同步状态与 AI 整理状态是分开的：一条记录可以已经同步、但还没整理。</p>
<ul id="recentList" class="list"></ul>
<p id="recentMsg" class="msg"></p>
<button id="refreshRecent" class="ghost" type="button" style="margin-top:8px">刷新列表</button>
</section>

<!-- AI 助理 -->
<section id="panelAssistant" class="card hidden">
<h1>AI 助理</h1>
<p class="hint">按你的问题选择模式：轻量优先用官方免费模型，深度分析读档案正文并用 DeepSeek Flash，执行前先给费用估算。</p>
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
    if (r.page === 'me') renderMe();
    window.scrollTo(0, 0);
  }

  // ---------------- 记一笔 ----------------
  var pendingDraftKey = 'lifeos_record_draft_v1';
  function saveDraft() {
    try { localStorage.setItem(pendingDraftKey, $('content').value); } catch (e) {}
  }
  function clearDraft() { try { localStorage.removeItem(pendingDraftKey); } catch (e) {} }

  function send() {
    var content = $('content').value.trim();
    if (!content) { setMsg('writeMsg', '写点什么再提交。', 'err'); return; }
    $('send').disabled = true;
    setMsg('writeMsg', '提交中…', '');
    $('lastResult').classList.add('hidden');
    api('/m/api/inbox', {
      method: 'POST',
      body: JSON.stringify({ content: content, created_at: new Date().toISOString() })
    }).then(function (d) {
      // 同步与否以服务端返回为准：没有 inbox_id 就不能声称已保存。
      var saved = !!d.inbox_id;
      var box = $('lastResult');
      box.textContent = 'Inbox ID：' + (d.inbox_id || '服务端未返回') +
        '\n同步状态：' + (saved ? (d.duplicate ? '已在云端（内容重复，未新增）' : '已同步（服务端已接收）') : '未确认——服务端没有返回记录 ID') +
        '\nAI 整理状态：' + (saved
            ? (d.ai_ready ? '待整理（云端每 10 分钟处理一小批）' : '未配置模型，先原样保留')
            : '未开始') +
        (d.status ? '\n服务端状态：' + d.status : '');
      box.classList.remove('hidden');
      if (saved) {
        setMsg('writeMsg', d.duplicate ? '这条内容已经提交过，未重复记录。' : '已保存到云端 Inbox。', 'ok');
        $('content').value = '';
        clearDraft();
        count();
        loadRecent();
      } else {
        setMsg('writeMsg', '服务端没有确认保存，内容已保留在输入框。', 'err');
        saveDraft();
      }
    }).catch(function (e) {
      if (e.message !== 'unauthorized') {
        setMsg('writeMsg', '保存失败：' + e.message + '。内容已留在输入框，可直接重试。', 'err');
        saveDraft();
      }
    }).finally(function () { $('send').disabled = false; });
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
        var box = el('div');
        box.appendChild(el('div', 't', String(r.inbox_id)));
        var chips = el('div', 'chips');
        chips.appendChild(el('span', 'chip ' + (r.sync_state === 'synced' ? 'confirmed' : 'conflict'), r.sync_label));
        chips.appendChild(el('span', 'chip ' + (r.organize_state === 'archived' ? 'confirmed' : 'incomplete'), r.organize_label));
        if (r.needs_review) chips.appendChild(el('span', 'chip pending_review', '待你确认'));
        box.appendChild(chips);
        box.appendChild(el('div', 'd', '来源 ' + (r.source_platform || '未知') + ' · 接收 ' + (r.received_at || '') +
          (r.linked_entity_id ? ' · 关联 ' + r.linked_entity_id : '')));
        if (r.error) box.appendChild(el('div', 'd', '失败原因：' + r.error));
        li.appendChild(box);
        if (r.sync_state === 'failed' || r.organize_state === 'pending') {
          var b = el('button', 'ghost', '重新排队整理');
          b.type = 'button';
          b.style.marginTop = '6px';
          b.addEventListener('click', function () {
            b.disabled = true;
            api('/m/api/sync/retry', { method: 'POST', body: JSON.stringify({ inbox_id: r.inbox_id }) })
              .then(function () { setMsg('recentMsg', '已重新排队，等待云端整理。', 'ok'); loadRecent(); })
              .catch(function (e2) { setMsg('recentMsg', '重试失败：' + e2.message, 'err'); b.disabled = false; });
          });
          li.appendChild(b);
        }
        ul.appendChild(li);
      });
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
    return {
      text: d.answer || '本次未生成答案。',
      detail: d.detail || '',
      uncertainty: d.uncertainty || '',
      next: d.recommended_next || [],
      sources: d.sources || [],
      read_sources: d.read_sources || [],
      unreadable_sources: d.unreadable_sources || [],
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
  function assistantSend() {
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
    setMsg('assistantMsg', assistantMode === 'deep' ? '深度模式：读取档案并制定计划…' : '轻量模式：检索档案…', '');
    api('/m/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ question: q, history: assistantHistory.slice(-6), mode: assistantMode })
    }).then(function (d) {
      if (d.needs_confirmation) {
        renderPlan(d);
        setMsg('assistantMsg', d.escalation_reason ? ('需要更多调用：' + d.escalation_reason) : '请核对计划与预算；确认后才会调用模型。', '');
      } else {
        var text = d.answer || '本次未生成答案。';
        assistantAppend('assistant', answerPayload(d));
        assistantHistory.push({ role: 'assistant', content: text });
        pushHistory('assistant', text);
        setMsg('assistantMsg', (d.usage && d.usage.calls) ? '已给出结论；实际用量见气泡下方。' : '快速查询完成。', 'ok');
      }
    }).catch(function (e) {
      if (e.message !== 'unauthorized') {
        setMsg('assistantMsg', '请求失败：' + e.message + '。问题已留在输入框之外，可复制重发。', 'err');
        $('assistantInput').value = q;
      }
    }).finally(function () { $('assistantSend').disabled = false; });
  }
  function assistantConfirm() {
    if (!currentPlan) return;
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
      else setMsg('assistantMsg', '状态：' + (d.status || 'partial') + (d.stopped_reason ? '；原因：' + d.stopped_reason : '') + '。', 'err');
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
      ? '深度：多来源档案综合、时间线与关系分析。先给计划与费用估算，确认后将调用 DeepSeek Flash。'
      : '轻量：日常提问、简单事实、短总结。优先免费模型，必要时才兜底。';
  }

  // ---------------- 档案库 ----------------
  var ARCH_TABS = [
    { key: 'timeline', label: '时间线' },
    { key: 'persons', label: '人物' },
    { key: 'places', label: '地点' },
    { key: 'documents', label: '文档' },
    { key: 'evidence', label: '原始证据' },
    { key: 'conflicts', label: '冲突' },
    { key: 'search', label: '搜索' }
  ];
  function crumb(parts) {
    var box = $('archiveCrumb');
    box.textContent = '';
    var back = el('button', null, '‹ 档案库');
    back.type = 'button';
    back.className = 'link';
    back.addEventListener('click', function () { go('#/archive/timeline'); });
    if (parts.length) box.appendChild(back);
  }
  function archTabs(active) {
    var seg = el('div', 'seg');
    ARCH_TABS.forEach(function (t) {
      var b = el('button', t.key === active ? 'on' : null, t.label);
      b.type = 'button';
      b.addEventListener('click', function () { go('#/archive/' + t.key); });
      seg.appendChild(b);
    });
    return seg;
  }
  function emptyBox(txt) { return el('div', 'empty', txt); }

  function renderArchive(parts) {
    var body = $('archiveBody');
    body.textContent = '';
    crumb(parts);
    var view = parts[0] || 'timeline';
    if (view === 'event' && parts[1]) return archEvent(decodeURIComponent(parts[1]));
    if (view === 'person' && parts[1]) return archPerson(decodeURIComponent(parts[1]));
    if (view === 'document' && parts[1]) return archDocument(decodeURIComponent(parts[1]));
    if (view === 'evidence' && parts[1]) return archEvidence(decodeURIComponent(parts[1]));
    body.appendChild(archTabs(['event', 'person', 'document'].indexOf(view) >= 0 ? 'timeline' : view));
    if (view === 'overview') return archOverview(body);
    if (view === 'timeline') return archTimeline(body);
    if (view === 'persons') return archPersonList(body);
    if (view === 'places') return archList(body, 'places', '地点');
    if (view === 'documents') return archList(body, 'documents', '文档');
    if (view === 'evidence') return archList(body, 'evidence', '原始证据');
    if (view === 'conflicts') return archConflicts(body);
    if (view === 'search') return archSearch(body);
    return archTimeline(body);
  }

  function archOverview(body) {
    body.appendChild(emptyBox('加载中…'));
    api('/m/api/archive/overview').then(function (d) {
      body.textContent = '';
      var c = d.counts || {};
      var grid = el('div', 'grid');
      [['事件', c.events], ['人物', c.persons], ['地点', c.places], ['文档', c.documents], ['原始证据', c.evidence], ['未裁决冲突', d.open_conflicts]]
        .forEach(function (kv) {
          var s = el('div', 'stat');
          s.appendChild(el('div', 'k', kv[0]));
          s.appendChild(el('div', 'v', kv[1] == null ? '—' : kv[1]));
          grid.appendChild(s);
        });
      body.appendChild(grid);
      body.appendChild(el('p', 'note', d.completeness ? d.completeness.note : ''));
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function eventRow(e) {
    var li = el('li');
    var b = el('button', 'item');
    b.type = 'button';
    b.appendChild(el('div', 't', (e.date || '时间未定') + '｜' + (e.title || e.event_id)));
    var chips = el('div', 'chips');
    chips.appendChild(el('span', 'chip ' + (e.confirm_state || ''), e.confirm_label || '未知'));
    if (e.category) chips.appendChild(el('span', 'chip', e.category));
    if (e.date_precision) chips.appendChild(el('span', 'chip', '精度 ' + e.date_precision));
    if (Number(e.open_conflicts) > 0) chips.appendChild(el('span', 'chip conflict', '有冲突'));
    b.appendChild(chips);
    if (e.excerpt) b.appendChild(el('div', 'd', e.excerpt));
    b.appendChild(el('div', 'id', e.event_id + (e.source_ref ? ' · 来源 ' + e.source_ref : '')));
    b.addEventListener('click', function () { go('#/archive/event/' + encodeURIComponent(e.event_id)); });
    li.appendChild(b);
    return li;
  }

  function archTimeline(body) {
    var state = { year: '', category: '' };
    var list = el('ul', 'list');
    var head = el('div');
    var ysel = el('input', null);
    ysel.type = 'search';
    ysel.placeholder = '按年份筛选，如 2022';
    ysel.setAttribute('aria-label', '按年份筛选');
    var csel = el('input', null);
    csel.type = 'search';
    csel.placeholder = '按类别筛选，如 教育 / 健康';
    csel.setAttribute('aria-label', '按类别筛选');
    var apply = el('button', 'ghost', '筛选');
    apply.type = 'button';
    var clear = el('button', 'link', '清除');
    clear.type = 'button';
    var row = el('div', 'row wraprow');
    row.appendChild(ysel); row.appendChild(csel); row.appendChild(apply); row.appendChild(clear);
    head.appendChild(row);
    body.appendChild(head);
    body.appendChild(list);

    function load() {
      list.textContent = '';
      list.appendChild(el('li', 'empty', '加载中…'));
      var q = '/m/api/archive/timeline?limit=60' +
        (state.year ? '&year=' + encodeURIComponent(state.year) : '') +
        (state.category ? '&category=' + encodeURIComponent(state.category) : '');
      api(q).then(function (d) {
        list.textContent = '';
        if (!d.events || !d.events.length) { list.appendChild(el('li', 'empty', '这个条件下云端没有记录。不代表没有发生，只代表尚未整理进来。')); return; }
        d.events.forEach(function (e) { list.appendChild(eventRow(e)); });
      }).catch(function (e) { list.textContent = ''; list.appendChild(el('li', 'empty', '读取失败：' + e.message)); });
    }
    apply.addEventListener('click', function () { state.year = ysel.value.trim(); state.category = csel.value.trim(); load(); });
    clear.addEventListener('click', function () { ysel.value = ''; csel.value = ''; state = { year: '', category: '' }; load(); });
    load();
  }

  function archEvent(id) {
    var body = $('archiveBody');
    body.appendChild(el('h1', null, '事件详情'));
    body.appendChild(emptyBox('加载中…'));
    api('/m/api/archive/event?id=' + encodeURIComponent(id)).then(function (d) {
      body.textContent = '';
      var e = d.event || {};
      body.appendChild(el('h1', null, e.title || id));
      var chips = el('div', 'chips');
      chips.appendChild(el('span', 'chip ' + (e.confirm_state || ''), e.confirm_label || '未知'));
      if (e.date) chips.appendChild(el('span', 'chip', e.date + (e.date_precision ? '（' + e.date_precision + '）' : '')));
      if (e.category) chips.appendChild(el('span', 'chip', e.category));
      if (e.life_stage) chips.appendChild(el('span', 'chip', e.life_stage));
      body.appendChild(chips);
      body.appendChild(el('div', 'id', id));
      if (e.date_text_original) body.appendChild(el('p', 'hint', '原始时间表达：' + e.date_text_original));
      if (e.notes) {
        body.appendChild(el('h2', null, '档案整理内容'));
        body.appendChild(el('div', 'result', e.notes));
      }
      if (d.people && d.people.length) {
        body.appendChild(el('h2', null, '相关人物'));
        var ul = el('ul', 'list');
        d.people.forEach(function (p) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', p.canonical_name || p.per_id));
          b.appendChild(el('div', 'd', (p.relation || '关系未登记') + (p.role ? '（' + p.role + '）' : '')));
          b.appendChild(el('div', 'id', p.per_id));
          b.addEventListener('click', function () { go('#/archive/person/' + encodeURIComponent(p.per_id)); });
          li.appendChild(b);
          ul.appendChild(li);
        });
        body.appendChild(ul);
      }
      if (d.places && d.places.length) {
        body.appendChild(el('h2', null, '相关地点'));
        var pl = el('div', 'chips');
        d.places.forEach(function (p) { pl.appendChild(el('span', 'chip', p.name || p.plc_id)); });
        body.appendChild(pl);
      }
      if (d.evidence && d.evidence.length) {
        body.appendChild(el('h2', null, '原始证据'));
        var elist = el('ul', 'list');
        d.evidence.forEach(function (v) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', v.title || v.evd_id));
          b.appendChild(el('div', 'd', (v.evidence_type || '') + (v.date ? ' · ' + v.date : '') + (v.original_location ? ' · 原件 ' + v.original_location : '')));
          b.addEventListener('click', function () { go('#/archive/evidence/' + encodeURIComponent(v.evd_id)); });
          li.appendChild(b);
          elist.appendChild(li);
        });
        body.appendChild(elist);
      }
      if (d.conflicts && d.conflicts.length) {
        body.appendChild(el('h2', null, '存在冲突（不自行裁定）'));
        d.conflicts.forEach(function (c) {
          body.appendChild(el('div', 'result', '旧版：' + (c.previous_claim || '—') + '\n新版：' + (c.current_claim || '—') +
            '\n更正来源：' + (c.correction_source || '—') + '\n状态：' + (c.resolution_status || '—')));
        });
      }
      if (e.source_ref || e.v4_path) {
        body.appendChild(el('h2', null, '来源追溯'));
        body.appendChild(el('div', 'result', 'source_ref：' + (e.source_ref || '—') + '\nv4_path：' + (e.v4_path || '—')));
      }
      body.appendChild(el('p', 'note', d.provenance_note || ''));
    }).catch(function (e2) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e2.message)); });
  }

  function archPersonList(body) {
    var wrap = el('div');
    var inp = el('input');
    inp.type = 'search';
    inp.placeholder = '搜索姓名或关系';
    inp.setAttribute('aria-label', '搜索人物');
    var btn = el('button', 'ghost', '搜索');
    btn.type = 'button';
    var row = el('div', 'row');
    row.appendChild(inp); row.appendChild(btn);
    wrap.appendChild(row);
    var list = el('ul', 'list');
    wrap.appendChild(list);
    body.appendChild(wrap);
    function load() {
      list.textContent = '';
      list.appendChild(el('li', 'empty', '加载中…'));
      api('/m/api/archive/persons?limit=60&q=' + encodeURIComponent(inp.value.trim())).then(function (d) {
        list.textContent = '';
        if (!d.persons || !d.persons.length) { list.appendChild(el('li', 'empty', '云端没有匹配的人物。')); return; }
        d.persons.forEach(function (p) {
          var li = el('li');
          var b = el('button', 'item');
          b.type = 'button';
          b.appendChild(el('div', 't', p.canonical_name + (p.relation ? '（' + p.relation + '）' : '')));
          b.appendChild(el('div', 'd', '相关事件 ' + (p.event_count == null ? '—' : p.event_count) + ' 条' + (p.first_seen ? ' · 首次出现 ' + p.first_seen : '')));
          b.appendChild(el('div', 'id', p.per_id));
          b.addEventListener('click', function () { go('#/archive/person/' + encodeURIComponent(p.per_id)); });
          li.appendChild(b);
          list.appendChild(li);
        });
      }).catch(function (e) { list.textContent = ''; list.appendChild(el('li', 'empty', '读取失败：' + e.message)); });
    }
    btn.addEventListener('click', load);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); load(); } });
    load();
  }

  function archPerson(id) {
    var body = $('archiveBody');
    body.appendChild(el('h1', null, '人物'));
    body.appendChild(emptyBox('加载中…'));
    api('/m/api/archive/person?id=' + encodeURIComponent(id)).then(function (d) {
      body.textContent = '';
      var p = d.person || {};
      var row = p.row || p.person || p;
      var name = row.canonical_name || row.name || id;
      body.appendChild(el('h1', null, name));
      var chips = el('div', 'chips');
      if (row.relation) chips.appendChild(el('span', 'chip', row.relation));
      if (row.confidence) chips.appendChild(el('span', 'chip', '置信 ' + row.confidence));
      if (row.review_status) chips.appendChild(el('span', 'chip', '审核 ' + row.review_status));
      body.appendChild(chips);
      body.appendChild(el('div', 'id', id));
      if (d.relation_note) body.appendChild(el('p', 'hint', d.relation_note));
      if (row.disambiguation) body.appendChild(el('p', 'hint', '消歧：' + row.disambiguation));
      body.appendChild(el('h2', null, '相关事件（' + ((d.events || []).length) + '）'));
      var ul = el('ul', 'list');
      (d.events || []).forEach(function (e) { ul.appendChild(eventRow(e)); });
      if (!(d.events || []).length) ul.appendChild(el('li', 'empty', '该人物在云端事件表中暂无关联记录。'));
      body.appendChild(ul);
      body.appendChild(el('p', 'note', d.note || ''));
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archList(body, kind, label) {
    var list = el('ul', 'list');
    body.appendChild(list);
    list.appendChild(el('li', 'empty', '加载中…'));
    api('/m/api/archive/list?kind=' + kind + '&limit=60').then(function (d) {
      list.textContent = '';
      var items = d.items || [];
      if (!items.length) { list.appendChild(el('li', 'empty', '暂无数据（尚未导入或未登记）。')); return; }
      items.forEach(function (x) {
        var li = el('li');
        var b = el('button', 'item');
        b.type = 'button';
        b.appendChild(el('div', 't', x.title || x.name || x.evd_id || x.doc_id || x.plc_id));
        var bits = [];
        if (x.category) bits.push(x.category);
        if (x.evidence_type) bits.push(x.evidence_type);
        if (x.place_type) bits.push(x.place_type);
        if (x.date) bits.push(x.date);
        if (x.first_seen) bits.push('首次 ' + x.first_seen);
        if (x.body_state) bits.push(x.body_state);
        if (x.original_location) bits.push('原件 ' + x.original_location);
        if (bits.length) b.appendChild(el('div', 'd', bits.join(' · ')));
        b.appendChild(el('div', 'id', x.doc_id || x.evd_id || x.plc_id || ''));
        if (kind === 'documents' && x.doc_id) b.addEventListener('click', function () { go('#/archive/document/' + encodeURIComponent(x.doc_id)); });
        else if (kind === 'evidence' && x.evd_id) b.addEventListener('click', function () { go('#/archive/evidence/' + encodeURIComponent(x.evd_id)); });
        else b.disabled = true;
        li.appendChild(b);
        list.appendChild(li);
      });
    }).catch(function (e) { list.textContent = ''; list.appendChild(el('li', 'empty', '读取失败：' + e.message)); });
  }

  function archDocument(id) {
    var body = $('archiveBody');
    body.appendChild(el('h1', null, '文档'));
    body.appendChild(emptyBox('加载中…'));
    api('/m/api/archive/document?id=' + encodeURIComponent(id) + '&max_chars=12000').then(function (d) {
      body.textContent = '';
      if (!d.ok) { body.appendChild(emptyBox('读取失败：' + (d.code || 'unknown'))); return; }
      body.appendChild(el('h1', null, d.title || id));
      var chips = el('div', 'chips');
      if (d.category) chips.appendChild(el('span', 'chip', d.category));
      chips.appendChild(el('span', 'chip ' + (d.body_included || d.body_md ? 'confirmed' : 'incomplete'), d.body_included || d.body_md ? '正文已入库' : '仅索引'));
      body.appendChild(chips);
      body.appendChild(el('div', 'id', id + (d.path ? ' · ' + d.path : '')));
      if (d.body_md) body.appendChild(el('div', 'result', String(d.body_md)));
      else body.appendChild(el('p', 'hint', '该文档只有索引，正文未入库，因此无法阅读内容。'));
      if (d.truncated) body.appendChild(el('p', 'note', '正文较长，此处为截断预览。'));
      body.appendChild(el('p', 'note', d.body_note || ''));
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archEvidence(id) {
    var body = $('archiveBody');
    body.appendChild(el('h1', null, '原始证据'));
    body.appendChild(emptyBox('加载中…'));
    api('/m/api/archive/evidence?id=' + encodeURIComponent(id)).then(function (d) {
      body.textContent = '';
      if (!d.ok) { body.appendChild(emptyBox('读取失败：' + (d.code || 'not_found'))); return; }
      var v = d.evidence || {};
      body.appendChild(el('h1', null, v.title || id));
      var chips = el('div', 'chips');
      if (v.evidence_type) chips.appendChild(el('span', 'chip', v.evidence_type));
      if (v.date) chips.appendChild(el('span', 'chip', v.date));
      if (v.backup_level) chips.appendChild(el('span', 'chip', '备份 ' + v.backup_level));
      body.appendChild(chips);
      if (v.original_location) body.appendChild(el('p', 'hint', '原件位置：' + v.original_location));
      if (v.sha256) body.appendChild(el('p', 'hint', 'SHA-256：' + String(v.sha256).slice(0, 24) + '…'));
      if (v.notes) body.appendChild(el('div', 'result', v.notes));
      body.appendChild(el('h2', null, '由它提炼出的结构化信息'));
      var ul = el('ul', 'list');
      (d.derived_events || []).forEach(function (e) {
        var li = el('li');
        var b = el('button', 'item');
        b.type = 'button';
        b.appendChild(el('div', 't', (e.date || '时间未定') + '｜' + e.title));
        b.appendChild(el('div', 'd', e.confirm_label || ''));
        b.appendChild(el('div', 'id', e.event_id));
        b.addEventListener('click', function () { go('#/archive/event/' + encodeURIComponent(e.event_id)); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      if (!(d.derived_events || []).length) ul.appendChild(el('li', 'empty', '尚未从该证据提炼出结构化事件。'));
      body.appendChild(ul);
      body.appendChild(el('p', 'note', d.note || ''));
    }).catch(function (e) { body.textContent = ''; body.appendChild(emptyBox('读取失败：' + e.message)); });
  }

  function archConflicts(body) {
    var list = el('ul', 'list');
    body.appendChild(list);
    list.appendChild(el('li', 'empty', '加载中…'));
    api('/m/api/archive/conflicts?limit=60').then(function (d) {
      list.textContent = '';
      var rows = d.conflicts || d.items || d.results || [];
      if (!Array.isArray(rows)) rows = [];
      if (!rows.length) { list.appendChild(el('li', 'empty', '没有未裁决冲突。')); return; }
      rows.forEach(function (c) {
        var li = el('li');
        li.appendChild(el('div', 't', (c.entity_id || '') + ' · ' + (c.conflict_key || '')));
        li.appendChild(el('div', 'd', '旧版：' + (c.previous_claim || '—')));
        li.appendChild(el('div', 'd', '新版：' + (c.current_claim || '—')));
        if (c.correction_source) li.appendChild(el('div', 'd', '更正来源：' + c.correction_source));
        list.appendChild(li);
      });
      body.appendChild(el('p', 'note', d.note || '冲突表示同一事实存在两个版本，系统不自行裁定。'));
    }).catch(function (e) { list.textContent = ''; list.appendChild(el('li', 'empty', '读取失败：' + e.message)); });
  }

  function archSearch(body) {
    var inp = el('input');
    inp.type = 'search';
    inp.placeholder = '关键词搜索事件、人物与文档';
    inp.setAttribute('aria-label', '关键词搜索');
    var btn = el('button', 'ghost', '搜索');
    btn.type = 'button';
    var row = el('div', 'row');
    row.appendChild(inp); row.appendChild(btn);
    body.appendChild(row);
    var out = el('div');
    body.appendChild(out);
    function run() {
      var q = inp.value.trim();
      if (!q) { out.textContent = ''; out.appendChild(emptyBox('请输入关键词。')); return; }
      out.textContent = '';
      out.appendChild(emptyBox('搜索中…'));
      api('/m/api/archive/search?q=' + encodeURIComponent(q) + '&limit=15').then(function (d) {
        out.textContent = '';
        var r = d.results || {};
        var any = false;
        Object.keys(r).forEach(function (k) {
          var arr = Array.isArray(r[k]) ? r[k] : [];
          if (!arr.length) return;
          any = true;
          out.appendChild(el('h2', null, (LAYER_CN[k] || k) + '（' + arr.length + '）'));
          var ul = el('ul', 'list');
          arr.forEach(function (x) {
            var li = el('li');
            var b = el('button', 'item');
            b.type = 'button';
            b.appendChild(el('div', 't', x.title || x.canonical_name || x.name || x.evd_id || '命中条目'));
            var meta = [];
            if (x.event_id) meta.push(x.event_id);
            if (x.per_id) meta.push(x.per_id);
            if (x.doc_id) meta.push(x.doc_id);
            if (x.date) meta.push(x.date);
            if (x.v4_path || x.path) meta.push(x.v4_path || x.path);
            if (meta.length) b.appendChild(el('div', 'id', meta.join(' · ')));
            var target = x.event_id ? '#/archive/event/' + encodeURIComponent(x.event_id)
              : x.doc_id ? '#/archive/document/' + encodeURIComponent(x.doc_id)
              : x.per_id ? '#/archive/person/' + encodeURIComponent(x.per_id) : null;
            if (target) b.addEventListener('click', function () { go(target); }); else b.disabled = true;
            li.appendChild(b);
            ul.appendChild(li);
          });
          out.appendChild(ul);
        });
        if (!any) out.appendChild(emptyBox('云端未检索到与该关键词相关的记录。这不代表没有发生，只代表尚未整理进来。'));
      }).catch(function (e) { out.textContent = ''; out.appendChild(emptyBox('搜索失败：' + e.message)); });
    }
    btn.addEventListener('click', run);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  }

  // ---------------- 我的 ----------------
  function renderMe() {
    var body = $('meBody');
    body.textContent = '';
    var loading = el('div', 'hint', '加载中…');
    body.appendChild(loading);
    Promise.all([
      api('/m/api/ai/status').catch(function () { return null; }),
      api('/m/api/ai/resources').catch(function () { return null; }),
      api('/m/api/ai/usage?days=30').catch(function () { return null; }),
      api('/m/api/sync/status').catch(function () { return null; })
    ]).then(function (res) {
      body.textContent = '';
      var status = res[0], resources = res[1], usage = res[2], sync = res[3];

      body.appendChild(el('h2', null, '系统状态'));
      var sysGrid = el('div', 'grid');
      [['Worker', status ? '在线' : '不可达'],
       ['D1', status && status.providers ? '权威数据源' : '未知'],
       ['KV', status ? '缓存/统计' : '未知'],
       ['AI Gateway', status && status.budget ? '已启用' : '未知']]
        .forEach(function (kv) {
          var s = el('div', 'stat');
          s.appendChild(el('div', 'k', kv[0]));
          s.appendChild(el('div', 'v', kv[1]));
          sysGrid.appendChild(s);
        });
      body.appendChild(sysGrid);

      body.appendChild(el('h2', null, 'AI 模型与路由'));
      if (!status) {
        body.appendChild(emptyBox('模型状态读取失败。'));
      } else {
        var ul = el('ul', 'list');
        (status.providers || []).forEach(function (p) {
          var li = el('li');
          li.appendChild(el('div', 't', p.name));
          var chips = el('div', 'chips');
          chips.appendChild(el('span', 'chip ' + (p.free ? 'free' : 'paid'), p.free ? '免费' : (p.paid ? '付费' : '未知')));
          chips.appendChild(el('span', 'chip ' + (p.configured ? 'confirmed' : 'unknown'), p.configured ? '已配置' : '未配置'));
          chips.appendChild(el('span', 'chip ' + (p.archive_allowed ? 'confirmed' : 'conflict'), p.archive_allowed ? '可读档案' : '禁止档案'));
          li.appendChild(chips);
          li.appendChild(el('div', 'd', '额度：' + ((p.limits && p.limits.free_quota) || '未知') + ' · 核实 ' + (p.verified || '—')));
          if (p.models && p.models.length) {
            li.appendChild(el('div', 'd', p.models.map(function (m) {
              return m.model + (m.cooling ? '（冷却中）' : '');
            }).join('、')));
          }
          ul.appendChild(li);
        });
        body.appendChild(ul);
        var bud = status.budget || {};
        body.appendChild(el('p', 'note', '付费预算：日 ¥' + ((bud.limits || {}).daily) + '、月 ¥' + ((bud.limits || {}).monthly) +
          '；已用 日 ¥' + ((bud.spend || {}).daily_cny) + '、月 ¥' + ((bud.spend || {}).monthly_cny) +
          '；' + (bud.paid_allowed ? '当前允许付费调用' : '已达上限，付费调用已停止（免费模型仍可用）') + '。'));
      }

      body.appendChild(el('h2', null, '额度与成本（区分数据来源）'));
      if (resources && resources.resources) {
        var rl = el('ul', 'list');
        resources.resources.forEach(function (r) {
          var li = el('li');
          li.appendChild(el('div', 't', r.name));
          var chips = el('div', 'chips');
          chips.appendChild(el('span', 'chip', r.cls_label));
          chips.appendChild(el('span', 'chip ' + (r.quota.exact ? 'confirmed' : 'unknown'), r.quota.source_label));
          li.appendChild(chips);
          li.appendChild(el('div', 'd', r.quota.display));
          li.appendChild(el('div', 'd', '本地统计：' + r.local_usage.calls + ' 次调用、' + r.local_usage.tokens + ' tokens、¥' + fmtMoney(r.local_usage.cost_cny)));
          li.appendChild(el('div', 'note', r.local_usage.scope_note));
          rl.appendChild(li);
        });
        body.appendChild(rl);
        body.appendChild(el('p', 'note', (resources.legend && resources.legend.rule) || ''));
        if (resources.reminders && resources.reminders.length) {
          body.appendChild(el('h2', null, '提醒（需人工处理）'));
          var bu = el('ul', 'list');
          resources.reminders.forEach(function (m) {
            var li = el('li');
            li.appendChild(el('div', 'd', m.text));
            if (m.url) li.appendChild(el('div', 'id', m.url));
            bu.appendChild(li);
          });
          body.appendChild(bu);
        }
      } else {
        body.appendChild(emptyBox('资源目录读取失败。'));
      }

      body.appendChild(el('h2', null, 'DeepSeek Flash 实际费用'));
      if (usage && usage.totals) {
        var t = usage.totals;
        var g = el('div', 'grid');
        [['总调用', t.calls], ['成功', t.ok_calls], ['失败', t.failed],
         ['免费调用', t.free_calls], ['付费调用', t.paid_calls],
         ['付费费用 CNY', fmtMoney(t.cost_cny)]]
          .forEach(function (kv) {
            var s = el('div', 'stat');
            s.appendChild(el('div', 'k', kv[0]));
            s.appendChild(el('div', 'v', kv[1]));
            g.appendChild(s);
          });
        body.appendChild(g);
        body.appendChild(el('p', 'note', '费用只统计经过 LifeOS Gateway 的调用；账号在其他处的消耗需看供应商控制台。'));
      } else body.appendChild(emptyBox('用量读取失败。'));

      body.appendChild(el('h2', null, '同步与整理'));
      if (sync && sync.counts) {
        var sc = sync.counts;
        var g2 = el('div', 'grid');
        [['已同步', sc.synced], ['同步失败', sc.failed], ['待 AI 整理', sc.organize_pending],
         ['已整理', sc.organize_archived], ['待你确认', sc.needs_review]]
          .forEach(function (kv) {
            var s = el('div', 'stat');
            s.appendChild(el('div', 'k', kv[0]));
            s.appendChild(el('div', 'v', kv[1]));
            g2.appendChild(s);
          });
        body.appendChild(g2);
        body.appendChild(el('p', 'note', sync.states_note + ' 最近整理心跳：' +
          ((sync.worker_heartbeat && sync.worker_heartbeat.at) || '无记录')));
      } else body.appendChild(emptyBox('同步状态读取失败。'));

      body.appendChild(el('h2', null, '隐私与权限'));
      var priv = el('ul', 'list');
      [
        '个人档案只发送给资源目录标记为"可读档案"的模型（Workers AI 与 DeepSeek）。',
        '第三方中转与未核实资源一律禁止读取档案与 KV 个人上下文。',
        '模型池权限由资源目录推导，目录缺项时默认拒绝。',
        'API Key 只存在服务端 Secrets，页面与日志都不出现。',
        '用量表只记录元数据，不保存提示词与档案原文。'
      ].forEach(function (t2) { priv.appendChild(el('li', 'd', t2)); });
      body.appendChild(priv);
      if (resources && resources.isolation) {
        body.appendChild(el('p', 'note', '隔离自检：' + (resources.isolation.ok ? '通过' : '发现问题 ' + JSON.stringify(resources.isolation.problems))));
      }

      body.appendChild(el('h2', null, '档案库健康'));
      api('/m/api/archive/overview').then(function (ov) {
        var box = el('div');
        var c = ov.counts || {};
        var total = (c.events || 0);
        var g3 = el('div', 'grid');
        [['事件', c.events], ['已确认', c.events_confirmed], ['AI 草稿待审', c.events_draft],
         ['无日期', c.events_no_date], ['未裁决冲突', ov.open_conflicts],
         ['仅索引文档', ov.documents_without_body]]
          .forEach(function (kv) {
            var s = el('div', 'stat');
            s.appendChild(el('div', 'k', kv[0]));
            s.appendChild(el('div', 'v', kv[1] == null ? '—' : kv[1]));
            if (kv[0] === '已确认' && total) {
              var bar = el('div', 'bar');
              var i = el('i');
              i.style.width = Math.round((kv[1] || 0) / total * 100) + '%';
              bar.appendChild(i);
              s.appendChild(bar);
            }
            g3.appendChild(s);
          });
        box.appendChild(g3);
        box.appendChild(el('p', 'note', (ov.completeness || {}).note || ''));
        body.appendChild(box);
      }).catch(function () { body.appendChild(emptyBox('档案健康读取失败。')); });
    });
  }

  // ---------------- 绑定 ----------------
  Object.keys(NAVBTN).forEach(function (k) {
    $(NAVBTN[k]).addEventListener('click', function () {
      go('#/' + k + (k === 'archive' ? '/timeline' : ''));
    });
  });
  window.addEventListener('hashchange', route);
  $('saveKey').addEventListener('click', connect);
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); connect(); } });
  $('content').addEventListener('input', function () { count(); saveDraft(); });
  $('assistantInput').addEventListener('input', count);
  $('send').addEventListener('click', send);
  $('refreshRecent').addEventListener('click', loadRecent);
  $('assistantSend').addEventListener('click', assistantSend);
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

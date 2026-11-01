// LifeOS mobile page (served by the Worker at /m).
// No secrets, no external assets, no user content is injected as HTML.

export const MOBILE_MANIFEST = {
  name: "LifeOS 手机入口",
  short_name: "LifeOS",
  start_url: "/m",
  scope: "/m",
  display: "standalone",
  background_color: "#f4f5f7",
  theme_color: "#111827",
  icons: [
    { src: "/m/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }
  ]
};

export const MOBILE_ICON = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">',
  '<rect width="180" height="180" rx="40" fill="#111827"/>',
  '<path d="M52 44h18v74h52v18H52z" fill="#f9fafb"/>',
  '<circle cx="132" cy="52" r="12" fill="#60a5fa"/>',
  '</svg>'
].join("");

export const MOBILE_HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#f4f5f7">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="LifeOS">
<link rel="manifest" href="/m/manifest.webmanifest">
<link rel="apple-touch-icon" href="/m/icon.svg">
<title>LifeOS 手机入口</title>
<style>
:root{color-scheme:light dark;--bg:#f4f5f7;--card:#ffffff;--text:#111827;--muted:#6b7280;--line:#e5e7eb;--accent:#2563eb;--accent2:#1d4ed8;--ok:#047857;--err:#b91c1c;--soft:#eef2ff}
@media (prefers-color-scheme:dark){:root{--bg:#0b1220;--card:#111827;--text:#e5e7eb;--muted:#9ca3af;--line:#1f2937;--accent:#60a5fa;--accent2:#93c5fd;--ok:#34d399;--err:#f87171;--soft:#172554}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--text)}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;font-size:17px;line-height:1.55;-webkit-text-size-adjust:100%}
.wrap{max-width:720px;margin:0 auto;padding:16px 16px calc(28px + env(safe-area-inset-bottom))}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 2px 4px}
.brand{font-size:24px;font-weight:750;letter-spacing:.2px}
.sub{font-size:13px;color:var(--muted);margin-top:1px}
.pill{font-size:12px;line-height:1;padding:8px 10px;border-radius:999px;background:#fee2e2;color:#991b1b;white-space:nowrap}
.pill.ok{background:#d1fae5;color:#065f46}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;margin:12px 0;box-shadow:0 1px 2px rgba(0,0,0,.04)}
h1{font-size:21px;line-height:1.3;margin:0 0 8px}
h2{font-size:16px;margin:14px 0 6px}
p{margin:8px 0}
.hint{font-size:13px;color:var(--muted);line-height:1.5}
.msg{min-height:24px;font-size:14px;margin:8px 0 0;color:var(--muted)}
.msg.ok{color:var(--ok)}
.msg.err{color:var(--err)}
textarea{width:100%;min-height:150px;resize:vertical;border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--text);padding:12px;font:inherit;font-size:17px;line-height:1.55;outline:none}
textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px}
button{font:inherit}
.primary{min-height:50px;padding:0 22px;border:0;border-radius:14px;background:var(--accent);color:#fff;font-size:17px;font-weight:650;cursor:pointer;touch-action:manipulation}
.primary:active{background:var(--accent2)}
.primary:disabled{opacity:.55;cursor:default}
.link{border:0;background:none;color:var(--muted);text-decoration:underline;padding:8px 0;font-size:14px;cursor:pointer}
.keyrow{display:flex;gap:8px;align-items:stretch;margin-top:10px}
.keyrow input{flex:1;min-width:0;min-height:50px;border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--text);padding:0 12px;font:inherit;font-size:16px;outline:none}
.keyrow input:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
.tabs{display:flex;gap:8px;margin:10px 0 2px}
.tab{flex:1;min-height:46px;border:1px solid var(--line);border-radius:999px;background:var(--card);color:var(--muted);font-size:16px;cursor:pointer}
.tab.active{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:650}
.hidden{display:none !important}
.answer{white-space:pre-wrap;background:var(--bg);border-left:3px solid var(--accent);border-radius:10px;padding:12px;font-size:17px;line-height:1.65;margin-top:10px}
.meta{font-size:13px;color:var(--muted);margin-top:8px;white-space:pre-wrap}
details{margin-top:10px;border-top:1px solid var(--line);padding-top:10px}
summary{cursor:pointer;color:var(--muted);font-size:14px}
.source{font-size:14px;color:var(--muted);margin:6px 0;word-break:break-word}
.context{white-space:pre-wrap;font-size:14px;line-height:1.55;color:var(--muted);margin-top:8px}
.result{white-space:pre-wrap;border:1px dashed var(--line);border-radius:12px;padding:10px;font-size:14px;margin-top:10px;background:var(--bg)}
.history .qa{border-top:1px solid var(--line);padding-top:10px;margin-top:10px}
.history .q{font-weight:650;font-size:15px}
.history .a{white-space:pre-wrap;color:var(--muted);font-size:15px;margin-top:4px}
.chat{display:flex;flex-direction:column;gap:9px;margin:10px 0 12px;max-height:48vh;overflow:auto;padding:2px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.chat .msg{flex:0 0 auto;max-width:94%;padding:10px 12px;border-radius:14px;white-space:pre-wrap;font-size:15px;line-height:1.55;word-break:break-word;overflow-wrap:anywhere}
.chat .msg.user{align-self:flex-end;background:var(--accent);color:#fff}
.chat .msg.assistant{align-self:flex-start;border:1px solid var(--line);background:var(--card)}
.chat .msg .meta{font-size:12px;color:var(--muted);margin-top:6px;white-space:pre-wrap}
.chat .msg.user .meta{color:#dbeafe}
/* 正式答案：醒目、加粗、大于依据文字 */
.chat .msg .lead{font-size:17px;font-weight:650;line-height:1.65;letter-spacing:.1px}
.chat .msg.user .lead{font-weight:500}
/* 详细依据/不确定/建议/来源：默认折叠 */
.chat details.sec{border-top:1px solid var(--line);padding-top:2px;margin-top:8px}
.chat details.sec:first-of-type{margin-top:10px}
.chat details.sec summary{font-size:14px;color:var(--muted);padding:6px 0;-webkit-tap-highlight-color:transparent}
.chat .sec-body{white-space:pre-wrap;font-size:14px;line-height:1.6;color:var(--muted);margin:2px 0 6px;word-break:break-word}
.chat details{border-top:1px solid var(--line);padding-top:6px;margin-top:6px}
.chat .source{font-size:12px;margin:4px 0}
.chat .src-name{font-size:14px;color:var(--text);word-break:break-word}
.chat .src-meta{font-size:12px;color:var(--muted);margin-top:2px;word-break:break-word}
.plan{white-space:pre-wrap;font-size:14px;line-height:1.55;color:var(--text)}
/* 计划卡正文自身滚动：否则 390px 视口下"确认执行/取消"会被推到视口外，无法确认。 */
#assistantPlanText{max-height:32vh;overflow:auto;-webkit-overflow-scrolling:touch}
.budget{display:flex;align-items:center;gap:8px;margin-top:10px}
.budget label{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted)}
.budget input{width:100px;min-height:40px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--text);padding:0 8px;font:inherit;font-size:16px}
.plan-actions{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}
.foot{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:8px 2px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;background:var(--soft);padding:1px 4px;border-radius:4px;word-break:break-all}
@media (max-width:420px){.wrap{padding:12px 12px calc(24px + env(safe-area-inset-bottom))}.card{padding:14px;border-radius:16px}.brand{font-size:22px}.row{align-items:flex-end}.primary{min-height:48px;padding:0 18px}}
</style>
</head>
<body>
<div class="wrap">
<header>
<div><div class="brand">LifeOS</div><div class="sub">你的个人档案</div></div>
<div id="conn" class="pill">未连接</div>
</header>

<section id="setup" class="card">
<h1>连接你的 LifeOS</h1>
<p class="hint">输入你保存在电脑上的访问密钥。密钥只保存在这台 iPhone 的浏览器里，不会写入页面、URL 或发送给第三方。</p>
<div class="keyrow">
<input id="key" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" placeholder="访问密钥">
<button id="saveKey" class="primary" type="button">连接</button>
</div>
<p id="setupMsg" class="msg"></p>
<details>
<summary>密钥在哪里？</summary>
<p class="hint">在电脑的 <code>C:\Users\13071\.lifeos\mobile_access_key.txt</code>。第一次使用请打开该文件复制；保存到密码管理器后可删除该文件。</p>
</details>
</section>

<section id="app" class="hidden">
<nav class="tabs">
<button id="tabWrite" class="tab active" type="button">记一笔</button>
<button id="tabAsk" class="tab" type="button">问档案</button>
<button id="tabAssistant" class="tab" type="button">AI 助理</button>
</nav>

<section id="panelWrite" class="card">
<h1>记到 LifeOS</h1>
<p class="hint">原样保存到云端 Inbox；云端会稍后整理。不要在这里写密码。</p>
<textarea id="content" maxlength="10000" placeholder="今天发生了什么？一个想法、一件事、一个待办都可以。" enterkeyhint="enter"></textarea>
<div class="row">
<span id="count" class="hint">0 / 10000</span>
<button id="send" class="primary" type="button">提交到云端</button>
</div>
<p id="writeMsg" class="msg"></p>
<div id="lastResult" class="result hidden"></div>
</section>

<section id="panelAsk" class="card hidden">
<h1>问 LifeOS</h1>
<p class="hint">只基于云端已有档案回答；查不到会明说。每次提问独立检索，页面保留最近对话。</p>
<textarea id="question" maxlength="500" placeholder="例如：我哪一年参加高考？" enterkeyhint="send"></textarea>
<div class="row">
<span id="qcount" class="hint">0 / 500</span>
<button id="ask" class="primary" type="button">提问</button>
</div>
<p id="askMsg" class="msg"></p>
<div id="answer" class="hidden"></div>
<div id="history" class="history"></div>
</section>

<section id="panelAssistant" class="card hidden">
<h1>AI 助理</h1>
<p class="hint">可以查时间线、人物关系、档案缺口。复杂任务先估算费用，确认后才调用模型；不会修改正式档案。</p>
<div id="assistantChat" class="chat"></div>
<textarea id="assistantInput" maxlength="2000" placeholder="例如：帮我梳理目前的人生时间线。" enterkeyhint="send"></textarea>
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
</section>

<footer class="foot">
<button id="clearKey" class="link" type="button">清除本机密钥</button>
<div class="hint">iPhone：Safari → 分享 → 添加到主屏幕</div>
</footer>
</section>
</div>
<script>
(function () {
  'use strict';
  var STORAGE_KEY = 'lifeos_mobile_key_v1';
  var memoryKey = '';
  var activeKey = '';

  function $(id) { return document.getElementById(id); }
  function storeGet() {
    try { return localStorage.getItem(STORAGE_KEY) || ''; } catch (e) { return memoryKey; }
  }
  function storeSet(v) {
    memoryKey = v;
    try { localStorage.setItem(STORAGE_KEY, v); } catch (e) {}
  }
  function storeClear() {
    memoryKey = '';
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  }
  function setConn(ok, text) {
    var el = $('conn');
    el.textContent = text;
    el.className = 'pill' + (ok ? ' ok' : '');
  }
  function setMsg(id, text, kind) {
    var el = $(id);
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function showSetup(text) {
    $('setup').classList.remove('hidden');
    $('app').classList.add('hidden');
    if (text) setMsg('setupMsg', text, 'err');
    else setMsg('setupMsg', '', '');
  }
  function showApp() {
    $('setup').classList.add('hidden');
    $('app').classList.remove('hidden');
  }
  function api(path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    headers['authorization'] = 'Bearer ' + activeKey;
    if (opts.body && !headers['content-type']) headers['content-type'] = 'application/json';
    return fetch(path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    }).then(function (r) {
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
    }).catch(function (e) {
      setConn(false, '未连接');
      if (e.message !== 'unauthorized') setMsg('setupMsg', '连接失败：' + e.message, 'err');
    });
  }
  function tab(name) {
    var write = name === 'write';
    var askTab = name === 'ask';
    var assistant = name === 'assistant';
    $('tabWrite').className = 'tab' + (write ? ' active' : '');
    $('tabAsk').className = 'tab' + (askTab ? ' active' : '');
    $('tabAssistant').className = 'tab' + (assistant ? ' active' : '');
    $('panelWrite').classList.toggle('hidden', !write);
    $('panelAsk').classList.toggle('hidden', !askTab);
    $('panelAssistant').classList.toggle('hidden', !assistant);
    if (write) $('content').focus();
    else if (askTab) $('question').focus();
    else $('assistantInput').focus();
  }
  function count() {
    $('count').textContent = $('content').value.length + ' / 10000';
    $('qcount').textContent = $('question').value.length + ' / 500';
    $('acount').textContent = $('assistantInput').value.length + ' / 2000';
  }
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
      setMsg('writeMsg', d.duplicate ? '这条内容已经提交过，未重复记录。' : '已提交到云端 Inbox。', 'ok');
      var box = $('lastResult');
      box.textContent = 'Inbox ID：' + d.inbox_id + '\n状态：' + d.status +
        '\nAI 整理：' + (d.ai_ready ? '已配置，等待云端处理' : '未配置，先保留在 Inbox');
      box.classList.remove('hidden');
      $('content').value = '';
      count();
      $('content').focus();
    }).catch(function (e) {
      if (e.message !== 'unauthorized') setMsg('writeMsg', '提交失败：' + e.message, 'err');
    }).finally(function () { $('send').disabled = false; });
  }
  function sourceLine(s) {
    var type = s && s.type ? s.type : 'source';
    var id = s && s.id ? s.id : '';
    var title = s && s.title ? s.title : '';
    return type + ' · ' + id + (title ? ' · ' + title : '');
  }
  function renderAnswer(d) {
    var box = $('answer');
    box.textContent = '';
    box.classList.remove('hidden');
    var main = document.createElement('div');
    main.className = 'answer';
    if (d.answer) {
      main.textContent = d.answer;
    } else if (d.sources && d.sources.length) {
      main.textContent = '已检索到以下档案，但未生成归纳答案。请查看下方依据与档案片段。';
    } else {
      main.textContent = '没有检索到相关档案。可以换一种说法，或先通过「记一笔」补充。';
    }
    box.appendChild(main);

    var meta = [];
    if (d.mode) meta.push('模式：' + d.mode);
    if (d.confidence) meta.push('置信度：' + d.confidence);
    if (d.uncertainty) meta.push('不确定：' + d.uncertainty);
    if (d.coverage_note) meta.push(d.coverage_note);
    if (d.missing_information && d.missing_information.length) {
      meta.push('未找到：' + d.missing_information.join('；'));
    }
    if (meta.length) {
      var m = document.createElement('div');
      m.className = 'meta';
      m.textContent = meta.join('\n');
      box.appendChild(m);
    }

    if (d.sources && d.sources.length) {
      var det = document.createElement('details');
      var sum = document.createElement('summary');
      sum.textContent = '依据（' + d.sources.length + ' 条）';
      det.appendChild(sum);
      d.sources.forEach(function (s) {
        var line = document.createElement('div');
        line.className = 'source';
        line.textContent = sourceLine(s);
        det.appendChild(line);
      });
      box.appendChild(det);
    }
    if (d.context_excerpt) {
      var cdet = document.createElement('details');
      var csum = document.createElement('summary');
      csum.textContent = '检索到的档案片段';
      cdet.appendChild(csum);
      var ctx = document.createElement('div');
      ctx.className = 'context';
      ctx.textContent = d.context_excerpt;
      cdet.appendChild(ctx);
      box.appendChild(cdet);
    }
  }
  function shortAnswer(d) {
    if (d.answer) return d.answer.length > 240 ? d.answer.slice(0, 240) + '…' : d.answer;
    if (d.sources && d.sources.length) return '已检索到 ' + d.sources.length + ' 条依据，未生成归纳答案。';
    return '未检索到相关档案。';
  }
  function addHistory(q, a) {
    var wrap = $('history');
    var qa = document.createElement('div');
    qa.className = 'qa';
    var qd = document.createElement('div');
    qd.className = 'q';
    qd.textContent = '问：' + q;
    var ad = document.createElement('div');
    ad.className = 'a';
    ad.textContent = '答：' + a;
    qa.appendChild(qd);
    qa.appendChild(ad);
    wrap.insertBefore(qa, wrap.firstChild);
    while (wrap.children.length > 8) wrap.removeChild(wrap.lastChild);
  }
  function ask() {
    var q = $('question').value.trim();
    if (!q) { setMsg('askMsg', '请输入问题。', 'err'); return; }
    $('ask').disabled = true;
    setMsg('askMsg', '检索中…', '');
    $('answer').classList.add('hidden');
    api('/m/api/ask', {
      method: 'POST',
      body: JSON.stringify({ question: q, mode: 'analysis' })
    }).then(function (d) {
      setMsg('askMsg', '', '');
      renderAnswer(d);
      addHistory(q, shortAnswer(d));
      $('question').value = '';
      count();
      $('question').focus();
    }).catch(function (e) {
      if (e.message !== 'unauthorized') setMsg('askMsg', '查询失败：' + e.message, 'err');
    }).finally(function () { $('ask').disabled = false; });
  }

  var assistantHistory = [];
  var currentPlan = null;
  var LAYER_CN = { event: '事件', document: '文档', person: '人物', evidence: '证据', stat: '云端统计', place: '地点' };

  function fmtMoney(n) {
    var x = Number(n || 0);
    return (Math.round(x * 10000) / 10000).toFixed(4);
  }
  var lastAutoTop = -1;
  var userScrolled = false;
  var lastUserEl = null;

  // 有限定位：只在"本轮问题"或"答案开头"需要进入视野时移动聊天区，
  // 绝不无条件滚到底；用户自己滚动后不再被拉回。
  function chatAnchor(el) {
    var chat = $('assistantChat');
    if (!el || !chat) return;
    var cr = chat.getBoundingClientRect();
    var er = el.getBoundingClientRect();
    chat.scrollTop += (er.top - cr.top) - 6;
    lastAutoTop = chat.scrollTop;
  }
  function sourceLineNode(s, readMap, unreadMap) {
    var wrap = document.createElement('div');
    wrap.className = 'source';
    var name = document.createElement('div');
    name.className = 'src-name';
    name.textContent = (LAYER_CN[s.type] || s.type || '资料') + '｜' + (s.title || s.id || '未命名');
    wrap.appendChild(name);
    var bits = [];
    if (s.id) bits.push(s.id);
    if (s.source_ref) bits.push('来源 ' + s.source_ref);
    if (s.source_path) bits.push(s.source_path);
    var r = s.id && readMap[s.id];
    var u = s.id && unreadMap[s.id];
    if (r) bits.push(r.truncated ? '已读正文 ' + r.chars + '/' + r.total + ' 字' : (r.chars ? '已读正文 ' + r.chars + ' 字' : '已读取'));
    if (u) bits.push('仅索引：' + u.why);
    if (bits.length) {
      var m = document.createElement('div');
      m.className = 'src-meta';
      m.textContent = bits.join(' · ');
      wrap.appendChild(m);
    }
    return wrap;
  }
  function addSection(chat, item, title, body) {
    var det = document.createElement('details');
    det.className = 'sec';
    var sum = document.createElement('summary');
    sum.textContent = title;
    det.appendChild(sum);
    var b = document.createElement('div');
    b.className = 'sec-body';
    b.textContent = body;
    det.appendChild(b);
    item.appendChild(det);
  }
  function assistantAppend(role, payload) {
    var chat = $('assistantChat');
    var item = document.createElement('div');
    item.className = 'msg ' + (role === 'user' ? 'user' : 'assistant');
    var lead = document.createElement('div');
    lead.className = 'lead';
    lead.textContent = (payload && payload.text) || '';
    item.appendChild(lead);
    if (role === 'user') lastUserEl = item;

    if (role !== 'user' && payload) {
      var readMap = {}, unreadMap = {};
      (payload.read_sources || []).forEach(function (x) { if (x && x.id) readMap[x.id] = x; });
      (payload.unreadable_sources || []).forEach(function (x) { if (x && x.id) unreadMap[x.id] = x; });
      if (payload.detail) addSection(chat, item, '查看分析依据', payload.detail);
      if (payload.uncertainty) addSection(chat, item, '查看不确定事项', payload.uncertainty);
      if (payload.next && payload.next.length) addSection(chat, item, '查看建议', payload.next.join('\n'));
      if (payload.sources && payload.sources.length) {
        var det = document.createElement('details');
        det.className = 'sec';
        var sum = document.createElement('summary');
        sum.textContent = '查看资料来源与证据（' + payload.sources.length + ' 条）';
        det.appendChild(sum);
        payload.sources.forEach(function (s) { det.appendChild(sourceLineNode(s, readMap, unreadMap)); });
        item.appendChild(det);
      }
      if (payload.meta) {
        var m = document.createElement('div');
        m.className = 'meta';
        m.textContent = payload.meta;
        item.appendChild(m);
      }
    }
    chat.appendChild(item);
    while (chat.children.length > 24) chat.removeChild(chat.firstChild);
    if (userScrolled) return;
    if (role === 'user') chatAnchor(item);
    else if (lastUserEl) chatAnchor(lastUserEl);
  }
  function assistantMeta(d) {
    var parts = [];
    if (d.level) parts.push('级别 ' + d.level);
    if (d.task_id) parts.push('Task ' + d.task_id);
    if (d.confidence) parts.push('置信 ' + d.confidence);
    if (d.uncertainty) parts.push('不确定：' + d.uncertainty);
    if (d.recommended_next && d.recommended_next.length) parts.push('建议：' + d.recommended_next.slice(0, 3).join('；'));
    if (d.cost) {
      parts.push('预算 ¥' + fmtMoney(d.cost.budget_cny) + '；实际 ¥' + fmtMoney(d.cost.spent_cny) +
        '；剩余 ¥' + fmtMoney(d.cost.remaining_cny));
      if (d.usage) {
        parts.push('调用 ' + (d.usage.calls || 0) + ' 次；输入 ' + (d.usage.prompt_tokens || 0) +
          '；输出 ' + (d.usage.completion_tokens || 0) + ' tokens');
        if (d.usage.estimated) parts.push('部分费用为估算');
      }
      if (d.cost.estimated) parts.push('费用含估算');
    }
    return parts.join('；');
  }
  function renderPlan(d) {
    var est = d.estimate || {};
    var model = d.model || {};
    var lines = [
      '任务：' + d.question,
      '级别：' + d.level + '（' + (d.task_type || '') + '）',
      '数据范围：' + ((d.data_scope || []).join('、') || '云端档案'),
      '计划：读取云端统计、年度时间线、人物/关系、文档正文与索引、证据、缺口/审核状态；复杂任务分两步分析。',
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
    // 手机上计划卡出现在输入框下方较远处；不滚动就看不到"确认执行"。
    try { $('assistantPlan').scrollIntoView({ block: 'nearest' }); } catch (e) { $('assistantPlan').scrollIntoView(); }
  }
  // 把后端响应整理成"结论 + 折叠依据"的展示载荷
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
  function assistantSend() {
    if (currentPlan) {
      setMsg('assistantMsg', '请先确认执行或取消当前任务计划。', 'err');
      return;
    }
    var q = $('assistantInput').value.trim();
    if (!q) { setMsg('assistantMsg', '请输入问题。', 'err'); return; }
    userScrolled = false;
    assistantHistory.push({ role: 'user', content: q });
    assistantAppend('user', { text: q });
    $('assistantInput').value = '';
    count();
    $('assistantSend').disabled = true;
    setMsg('assistantMsg', '判断任务类型并检索档案…', '');
    api('/m/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ question: q, history: assistantHistory.slice(-6) })
    }).then(function (d) {
      if (d.needs_confirmation) {
        renderPlan(d);
        setMsg('assistantMsg', d.escalation_reason ? ('需要一次以上模型调用：' + d.escalation_reason) : '请核对计划与预算；确认后才会调用模型。', '');
      } else {
        var text = d.answer || '本次未生成答案。';
        assistantAppend('assistant', answerPayload(d));
        assistantHistory.push({ role: 'assistant', content: text });
        setMsg('assistantMsg', (d.usage && d.usage.calls) ? '已读取正文并给出结论；实际费用见「查看分析依据」下方。' : '快速查询完成。', 'ok');
      }
    }).catch(function (e) {
      if (e.message !== 'unauthorized') setMsg('assistantMsg', '助理请求失败：' + e.message, 'err');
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
        d.stopped_reason === 'budget' ? '预算不足，已停止新的模型调用；已完成的部分见上。' :
          '本次未生成答案。');
      assistantAppend('assistant', answerPayload(d));
      assistantHistory.push({ role: 'assistant', content: text });
      if (d.status === 'completed') setMsg('assistantMsg', '完成。实际费用见上方。', 'ok');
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
    api('/m/api/assistant/cancel', {
      method: 'POST',
      body: JSON.stringify({ plan_id: pid })
    }).then(function () {
      $('assistantPlan').classList.add('hidden');
      currentPlan = null;
      setMsg('assistantMsg', '已取消；不会继续新的模型调用。', 'ok');
    }).catch(function (e) {
      if (e.message !== 'unauthorized') setMsg('assistantMsg', '取消失败：' + e.message, 'err');
    });
  }

  $('saveKey').addEventListener('click', connect);
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); connect(); } });
  $('tabWrite').addEventListener('click', function () { tab('write'); });
  $('tabAsk').addEventListener('click', function () { tab('ask'); });
  $('tabAssistant').addEventListener('click', function () { tab('assistant'); });
  $('content').addEventListener('input', count);
  $('question').addEventListener('input', count);
  $('assistantInput').addEventListener('input', count);
  // 用户一旦自己滚动聊天区，就停止任何自动定位（直到下一轮提问）。
  // 按位置比对判断，不用时间窗口：刚定位完用户就划一下，也必须识别出来。
  $('assistantChat').addEventListener('scroll', function () {
    if (Math.abs(this.scrollTop - lastAutoTop) > 2) userScrolled = true;
  });
  $('send').addEventListener('click', send);
  $('ask').addEventListener('click', ask);
  $('assistantSend').addEventListener('click', assistantSend);
  $('assistantConfirm').addEventListener('click', assistantConfirm);
  $('assistantPlanCancel').addEventListener('click', assistantCancelPlan);
  $('clearKey').addEventListener('click', function () {
    storeClear();
    activeKey = '';
    setConn(false, '未连接');
    $('key').value = '';
    showSetup('已清除本机密钥。');
  });
  $('question').addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); ask(); }
  });
  $('content').addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send(); }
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
    }).catch(function () {
      setConn(false, '未连接');
      showSetup('');
    });
  } else {
    setConn(false, '未连接');
    showSetup('');
  }
  count();
})();
</script>
</body>
</html>`;

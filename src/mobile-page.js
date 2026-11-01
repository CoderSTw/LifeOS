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
    $('tabWrite').className = 'tab' + (write ? ' active' : '');
    $('tabAsk').className = 'tab' + (write ? '' : ' active');
    $('panelWrite').classList.toggle('hidden', !write);
    $('panelAsk').classList.toggle('hidden', write);
    if (write) $('content').focus(); else $('question').focus();
  }
  function count() {
    $('count').textContent = $('content').value.length + ' / 10000';
    $('qcount').textContent = $('question').value.length + ' / 500';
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

  $('saveKey').addEventListener('click', connect);
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); connect(); } });
  $('tabWrite').addEventListener('click', function () { tab('write'); });
  $('tabAsk').addEventListener('click', function () { tab('ask'); });
  $('content').addEventListener('input', count);
  $('question').addEventListener('input', count);
  $('send').addEventListener('click', send);
  $('ask').addEventListener('click', ask);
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

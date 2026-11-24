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
  background_color: "#FFFFFF",
  theme_color: "#FFFFFF",
  icons: [
    { src: "/m/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" },
    { src: "/m/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/m/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }
  ]
};

// 品牌标志：开口圆环 + 一枚轨道点（"生活的轨道"），扁平单色蓝，浅底圆角。
// 自有图形，不抄任何现成 logo；同一图形也用在首页空态。

// 主屏/PWA 用 PNG 图标（180=apple-touch，192/512=manifest）。由品牌 SVG 经 Chrome 无头渲染。
export const MOBILE_ICON_PNGS = {
  "apple-touch-icon.png": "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",
  "icon-192.png": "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",
  "icon-512.png": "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"
};

export function mobileIconPng(name) {
  const b64 = MOBILE_ICON_PNGS[name];
  if (!b64) return new Response("not found", { status: 404 });
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Response(bytes, {
    status: 200,
    headers: { "content-type": "image/png", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" }
  });
}
export const MOBILE_ICON = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">',
  '<rect width="180" height="180" rx="40" fill="#F6F7F9"/>',
  '<path d="M115 47A50 50 0 1 0 139 99" fill="none" stroke="#4D6BFE" stroke-width="14" stroke-linecap="round"/>',
  '<circle cx="135" cy="69" r="10" fill="#4D6BFE"/>',
  '</svg>'
].join("");

// 构建号：页面自愈用。改了它，手机上残留的旧页面下次打开会自动换新。
export const MOBILE_BUILD = "2026-11-24T01:42:00Z";

export const MOBILE_HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#FFFFFF">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="LifeOS">
<meta name="lifeos-build" content="__LIFEOS_BUILD__">
<link rel="icon" href="/m/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" sizes="180x180" href="/m/apple-touch-icon.png">
<link rel="manifest" href="/m/manifest.webmanifest?v=__LIFEOS_BUILD__">
<title>LifeOS</title>
<style>
:root{
  --bg:#FFFFFF; --card:#FFFFFF; --ink:#14161C; --ink2:#5A6172; --ink3:#9AA0AE;
  --line:#ECEEF2; --soft:#EDEFF2; --blue:#4D6BFE;
  --green:#22A06B; --yellow:#D89614; --red:#E5484D;
  --group:#F4F5F7; --sub:#FFFFFF;
  --ui:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif;
  --safe-b:env(safe-area-inset-bottom,0px);
  /* 极简输入区配色（2026-11-23）：白底/细灰边/极淡影；暗色档在下方 media 覆盖 */
  --composer-bg:#FFFFFF; --composer-line:#E4E7EC;
  --composer-shadow:0 1px 3px rgba(20,22,28,.04),0 4px 14px rgba(20,22,28,.03);
}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
/* 2026-11-23 Owner：全局取消滚动条（所有可上下滑的页面都不要右侧灰条）。
   WebKit 用 ::-webkit-scrollbar{display:none}，Firefox 用 scrollbar-width:none。
   滚动本身保留，只是不画滚动条。 */
*{scrollbar-width:none;-ms-overflow-style:none}
*::-webkit-scrollbar{display:none;width:0;height:0}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%;background:var(--bg);height:100%;overflow:hidden;overscroll-behavior:none}
html,body{height:100%}
body{
  margin:0;background:var(--bg);color:var(--ink);font-family:var(--ui);
  font-size:15px;line-height:1.6;
  display:flex;flex-direction:column;
  /* 高度优先用 JS 锁定值 --app-h（修 iOS 26/27 键盘收回后 dvh 卡住的 bug）；dvh 仅作冷启动兜底 */
  height:100dvh;height:var(--app-h,100dvh);
  overflow:hidden;overscroll-behavior:none;
}
/* iOS 26+ Safari 状态栏/工具栏着色稳定：Safari 在"边中点内 4px"处取第一个 fixed/sticky 元素的底色。
   在右、下边各贴一条同底色 fixed 细条（大部分在屏外、肉眼不可见、不挡点击），
   让状态列/工具栏始终取页面底色，不随滚动内容变来变去。顶部靠已改白的吸顶栏。 */
.edge-tint{position:fixed;background:var(--bg);pointer-events:none;z-index:41}
.edge-tint-r{top:0;bottom:0;right:-8px;width:12px}
.edge-tint-b{left:0;right:0;bottom:-8px;height:12px}
/* 顶栏 */
.top{
  display:none;
}
#btnSettings{
  flex:0 0 44px;width:44px;min-width:44px;height:44px;border-radius:50%;background:var(--card);
  border:1px solid var(--line);box-shadow:0 2px 10px rgba(20,22,28,.06);
  color:var(--ink);padding:0;display:flex;align-items:center;justify-content:center;
}
#btnSettings:active{background:var(--soft)}
/* 圆钮里的图标不做" inline 图标下移"补偿，否则汉堡线会偏离圆心 */
#btnSettings svg{transform:none}
.top h1{font-size:16px;font-weight:600;margin:0;letter-spacing:.2px}
/* 首页顶部两条提示（今日一句条、外屏挤窄提示）已按 Owner 2026-11-17 要求彻底移除。
   滚动条已在全局统一取消（见顶部 *::-webkit-scrollbar 规则）。 */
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
  flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;
  padding:20px 16px 8px;display:flex;flex-direction:column;gap:14px;
}
/* 2026-11-23 Owner：外屏空态首页（只有品牌+引导语）不该能上下拉动。
   有对话后 hideEmpty() 移除 .empty-state，滚动恢复（历史消息仍需滑）。 */
.chat.empty-state{overflow:hidden}
.empty{margin:auto;text-align:center;color:var(--ink3);padding:40px 24px}
.empty .t{font-size:15px;color:var(--ink2);margin:0}
.empty .brand{width:54px;height:54px;margin:0 auto 16px;display:block;color:var(--blue)}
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
.meta{font-size:11px;color:var(--ink3);margin-top:8px;display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.meta .und{margin:0;gap:5px}
.meta .und-tag{padding:2px 9px;font-size:11px;line-height:1.45}
.recv-line{font-size:11px;line-height:1.5;color:var(--ink3);background:var(--soft);border-radius:10px;padding:5px 10px;margin:0 0 7px;display:flex;align-items:flex-start;gap:6px}
.recv-line b{color:var(--ink2);font-weight:600;flex:none}
.recv-line span{word-break:break-word}
.sys-hl{padding:9px 11px;border-radius:12px;background:var(--card);border:1px solid var(--line);margin-bottom:6px;font-size:12px;line-height:1.55}
.sys-hl:first-child{color:var(--ink2);font-weight:600}
.sys-job{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid var(--line);font-size:11px}
.sys-job:last-child{border-bottom:0}
.sys-job b{color:var(--blue);font-weight:600}
/* 系统健康：三格数字，一眼看完，不靠读段落 */
.hm-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:0 0 9px}
.hm-metric{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:9px 6px 8px;text-align:center;min-width:0}
.hm-num{font-size:19px;line-height:1.15;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hm-label{font-size:10px;line-height:1.3;color:var(--ink3);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hm-metric.good .hm-num{color:var(--green)}
.hm-metric.warn .hm-num{color:var(--yellow)}
.hm-metric.bad .hm-num{color:var(--red)}
/* 个人健康：一条建议，标题 / 依据 / 动作三段，长文自动收口 */
.ph-focus{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:11px 12px;margin:0 0 4px}
.ph-title{font-size:14px;font-weight:650;line-height:1.42;color:var(--ink);word-break:break-word}
.ph-why{font-size:12px;line-height:1.55;color:var(--ink2);margin-top:5px;word-break:break-word}
.ph-action{font-size:12px;line-height:1.55;color:var(--blue);font-weight:600;margin-top:7px;word-break:break-word}
.ph-focus.good .ph-title{color:var(--green)}
.ph-focus.warn .ph-title{color:var(--yellow)}
.ph-focus.neutral .ph-title{color:var(--ink2)}
.ph-more-row{padding:8px 11px;border-radius:11px;background:var(--card);border:1px solid var(--line);margin-bottom:6px;font-size:11px;line-height:1.5;color:var(--ink2)}
.ph-more-row b{display:block;font-size:12px;color:var(--ink);font-weight:600;margin-bottom:2px}
.h-more-h{display:flex;align-items:center;justify-content:space-between;width:100%;border:0;background:none;padding:9px 2px 0;margin:0;font-family:inherit;font-size:11px;color:var(--ink3);cursor:pointer;-webkit-tap-highlight-color:transparent}
.h-more-h span{font-size:16px;line-height:1;transition:transform .3s var(--spring-sheet)}
#thealthSec.open .h-more-h span{transform:rotate(90deg)}
/* 等待中的三点动画 */
.detail-more{margin-top:6px;border-left:2px solid var(--line);padding-left:10px}
.detail-more summary{cursor:pointer;color:var(--ink3);font-size:13px;list-style:none}
.detail-more summary::-webkit-details-marker{display:none}
.detail-more summary:before{content:"▸ ";transition:transform .18s ease}
.detail-more[open] summary:before{content:"▾ "}
.detail-body{margin-top:6px;color:var(--ink2);font-size:14px;line-height:1.7;white-space:pre-wrap}
.typing{display:flex;align-items:center;gap:6px;padding:6px 0 8px;color:var(--ink3);font-size:13px}
.typing:after{content:"在想";letter-spacing:.5px;animation:breath 2.4s ease-in-out infinite}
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
  flex:0 0 auto;background:transparent;border-top:0;
  padding:6px 12px calc(10px + var(--safe-b));
}
/* 三天版：只留输入框；模型/角色/任务入口收进设置，不在首页出现 */
.ctrlrow{display:none}
.mode-chip{
  display:flex;align-items:center;gap:6px;max-width:62%;
  border:1px solid var(--line);border-radius:999px;background:var(--card);
  color:var(--ink2);font-family:inherit;font-size:12.5px;line-height:1;padding:7px 12px;
  cursor:pointer;outline:none;white-space:nowrap;overflow:hidden;
}
.mc-status{color:var(--ink3);font-size:12px;letter-spacing:.02em;padding:7px 2px;user-select:none}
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
/* 模块标签三色（浅淡）：查询=蓝 / 记录=绿 / 问答=琥珀 */
.und-tag.kind-chip.query{color:#3F5BE0;background:rgba(77,107,254,.09)}
.und-tag.kind-chip.record{color:#1E8A5B;background:rgba(34,160,107,.09)}
.und-tag.kind-chip.ask{color:#B07A12;background:rgba(216,150,20,.12)}
.und-tag.kind-chip.kind-task{color:#7A5AF8;background:rgba(122,90,248,.11)}
/* 输入回执：这条已经存住了，几点存的（不是装饰，是让你敢下笔的凭证） */
.saved-at{font-size:11px;color:var(--ink3);white-space:nowrap}
.saved-at b{font-weight:500;color:var(--ink2)}
.answer-note{font-size:11.5px;color:var(--ink3);margin-top:8px;line-height:1.55}
.und-tag.kind-chip.gone{color:var(--ink3);background:var(--soft);text-decoration:line-through}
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
/* 顶部账号条：对齐 DeepSeek——头像 + 名字 + 一行状态 */
.set-account{
  display:flex;align-items:center;gap:12px;padding:4px 2px 10px;margin-bottom:2px;
}
.set-avatar{
  flex:0 0 44px;width:44px;height:44px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  background:var(--blue);color:#fff;font-size:19px;font-weight:600;
}
.set-who{display:flex;flex-direction:column;gap:2px;min-width:0}
.set-who b{font-size:15px;color:var(--ink);font-weight:600}
.set-who small{font-size:11.5px;color:var(--ink3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.set-group{
  font-size:12px;color:var(--ink3);letter-spacing:.04em;
  padding:20px 2px 4px;font-weight:var(--fw-strong);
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
/* 输入区两层结构（2026-11-23 Owner 定，全局统一：手机/电脑、竖屏/横屏一致）：
   上层文字框（起步两行、随字长高），下层左侧两枚模式胶囊 + 右侧单独圆形发送钮。
   参照 DeepSeek 输入框：一个圆角大框包住全部，不再是一行挤在一起。
   极简档（2026-11-23 Owner）：白底 + 1px 细灰边 + 很淡阴影；模式态边框/阴影换对应色。 */
.composer{
  display:flex;flex-direction:column;align-items:stretch;gap:4px;
  background:var(--composer-bg);border:1px solid var(--composer-line);border-radius:16px;
  box-shadow:var(--composer-shadow);
  padding:8px 10px 7px;
  transition:border-color .2s ease,box-shadow .2s ease;
}
#input{
  display:block;width:100%;resize:none;border:0;background:transparent;color:var(--ink);
  padding:2px 4px;font-family:inherit;
  /* 必须 >=16px：iOS 对小于 16px 的输入框会自动放大页面 */
  font-size:16px;line-height:1.5;
  max-height:110px;min-height:48px;outline:none;
}
.composer-foot{display:flex;align-items:center;justify-content:space-between;gap:6px}
.composer-toggles{display:flex;align-items:center;gap:6px;min-width:0}
#input:focus{border-color:transparent;background:transparent}
.send{
  flex:0 0 auto;width:34px;height:34px;border-radius:50%;border:0;cursor:pointer;
  background:var(--blue);color:#fff;margin:0 2px;
  display:flex;align-items:center;justify-content:center;padding:0;
}
.send svg{width:16px;height:16px;display:block;transform:none}
.send:disabled{background:var(--card);color:var(--ink3);cursor:default}
/* 抽屉 */
/* scrim 是「点外部关闭」的命中层，视觉上近乎不可见（深色遮罩由 scrim2 负责）。
   背景色恒定近透明，不随 set-open/sess-open 切换——否则关闭瞬间 body class 先掉、
   背景从 .28 跳深再随 opacity .2s 淡出，会闪一下灰（2026-11-23 真机反馈）。
   iOS Safari 对完全 transparent 元素偶发不做命中测试，故用极低 alpha 实色稳定可点。 */
.scrim{
  position:fixed;inset:0;background:rgba(20,22,28,0.008);opacity:0;pointer-events:none;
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
}
/* 设置抽屉：滑入覆盖（不再缩放/平移主页，避免四周缝隙和投影被状态栏采样出灰边）。
   右滑手势可跟手拖拽，松手按速度吸附。 */
:root{--set-w:min(78vw,300px)}
/* 控件面色：页面底已定为纯白，控件必须自带 1–3% 微明度才看得见（Owner 2026-11-17 真机外屏反馈） */
:root{--btn-face:rgba(255,255,255,0);--btn-rim:rgba(20,22,28,.10);--btn-hi:rgba(255,255,255,.85);--btn-sh:inset 0 -1px 1px rgba(20,22,28,.06);--field-face:#EDEFF2}
#app{
  position:relative;height:100%;display:flex;flex-direction:row;
  background:var(--bg);transform-origin:0 50%;
  transition:transform .42s var(--spring-sheet),border-radius .42s var(--spring-sheet),box-shadow .42s var(--spring-sheet),filter .35s ease;
}
.main-col{flex:1;min-width:0;height:100%;display:flex;flex-direction:column}
/* 操作轨：窄屏时绝对定位回左上（现状）；外屏时成为右侧竖栏（Apple HIG：折叠态工具栏置侧边） */
.rail{display:none}
body:not(.posture-cover):not(.posture-wide) .rail{
  display:flex;position:absolute;top:7px;left:12px;z-index:21;
}
.rail-brand{display:none}
body:not(.posture-cover) #btnRefresh{display:none}
body{transition:background .42s var(--spring-sheet)}
body.set-open,body.sess-open{background:var(--bg)}
/* 设置 / 对话记录打开：主页轻微缩小 + 高斯模糊（景深），贴抽屉侧的边不动，状态栏侧不露灰 */
body.set-open #app,body.sess-open #app{transform:scale(.94);filter:blur(5px);-webkit-filter:blur(5px)}
body.dragging #app,body.dragging .drawer.left,body.dragging .drawer.sess,body.dragging .scrim{transition:none}
.drawer.left{
  right:auto;left:0;width:var(--set-w);max-width:340px;transform:translateX(-102%);
  transition:transform .42s var(--spring-sheet);
}
/* 对话记录：固定左侧左入（设置占右侧，两者分区）。不随外屏镜像，始终贴左缘。 */
.drawer.sess{
  right:auto;left:0;width:var(--set-w);max-width:340px;transform:translateX(-102%);
  transition:transform .42s var(--spring-sheet);z-index:60;
}
.drawer.sess:not(.on){box-shadow:none}
.drawer.sess.on{transform:translateX(0)}
/* 设置/对话：scrim 只作为「点外部关闭」的命中层，视觉上近乎不可见。
   iOS Safari 对完全 transparent 的元素偶尔不做命中测试，故用 alpha 极低的实色（肉眼不可见但稳定可点）。 */
body.sess-open .scrim,body.set-open .scrim{background:rgba(20,22,28,0.008)}
/* ---- 外屏（折叠态）：左 16:9 内容列 + 右侧操作轨；抽屉镜像为右入、主内容左推 ---- */
body.posture-cover #app{transform-origin:100% 50%}
/* 外屏：内容列铺满整宽（不再给右轨让竖列），输入框可横向拉满 */
body.posture-cover .main-col{flex:1 1 100%;max-width:100%}
/* 内屏竖（较宽竖屏）顶部有一点被遮挡：补一段顶部安全区；外屏(<600)不受影响 */
@media (min-width:600px){body.posture-cover .main-col{padding-top:calc(env(safe-area-inset-top,0px) + 44px)}}
/* 今天页（整页覆盖，起点更靠上）顶部单独补：比聊天页再多 10px */
@media (min-width:600px){body.posture-cover .tpage-scroll{padding-top:calc(env(safe-area-inset-top,0px) + 54px)}}
/* 操作轨改为右下角横排浮层：贴在输入框上方、靠右，不占内容宽度 */
body.posture-cover .rail{
  /* 2026-11-23：输入区改两层后变高（实测 dock 110px），三键要整体上移才不压进输入框。
     原 bottom:52px 时三键底部 y632 已压进输入框顶部 y574；改为 118px 让三键底部落在输入框上方。 */
  position:absolute;right:12px;bottom:calc(118px + var(--safe-b));z-index:15;
  display:flex;min-width:0;flex-direction:row-reverse;align-items:center;gap:9px;padding:0;
}
/* 横排顺序：row-reverse 下视觉左→右 = 刷新 / 运动 / 今天（今天最右） */
body.posture-cover #btnToday{order:1}
body.posture-cover #btnExercise{order:2}
body.posture-cover #btnRefresh{order:3}
body.posture-cover .dock{padding-left:8px;padding-right:8px}
/* ---- 训练弧：以训练钮为圆心的放射菜单。外屏(left-up 弧) / 横屏电脑版(right-down 弧) 共用
   同一块 exPanel 与三个 .ex-btn，只是 arcLayout() 按姿态换圆心和角度（2026-11-23） ---- */
body.posture-cover #exPanel,body.posture-wide #exPanel{
  position:fixed;left:0;top:0;right:0;bottom:0;width:auto;max-width:none;
  padding:0;gap:0;pointer-events:none;z-index:16;
}
body.posture-cover #exPanel .ex-btn,body.posture-wide #exPanel .ex-btn{
  position:absolute;left:0;top:0;margin:0;pointer-events:auto;
  transition:transform .42s var(--spring-sheet);
  will-change:transform;
}
/* 弧打开：仅内容区轻微缩小+模糊(1.6px)，工具栏和动作按钮保持清晰 */
body.posture-cover .main-col{transition:transform .34s var(--spring-sheet),filter .34s ease}
body.posture-cover.ex-open .main-col{transform:scale(.98);filter:blur(1.6px);-webkit-filter:blur(1.6px)}
/* 训练钮打开变×（45°旋入）+ 放大+柔光 */
#btnExercise{transition:transform .3s var(--spring-sheet),box-shadow .3s ease,opacity .24s ease,filter .24s ease}
#btnExercise .ex-ico{transition:transform .32s var(--spring-sheet),opacity .2s ease}
#btnExercise .ex-x{position:absolute;left:50%;top:50%;width:22px;height:22px;transform:translate(-50%,-50%) rotate(-90deg);opacity:0;pointer-events:none;transition:transform .32s var(--spring-sheet),opacity .2s ease}
body.ex-open #btnExercise .ex-ico{transform:rotate(90deg);opacity:0}
body.ex-open #btnExercise .ex-x{transform:translate(-50%,-50%) rotate(0deg);opacity:1}
body.ex-open #btnExercise{transform:scale(1.1);box-shadow:0 0 0 1.5px rgba(77,107,254,.30),0 2px 8px rgba(77,107,254,.16);z-index:17}
body.ex-open #btnExercise .ex-done{display:none}
/* 其它轨钮：模糊+压暗，仍可点（点了先收起弧再执行） */
body.posture-cover #btnRefresh,body.posture-cover #btnToday{transition:filter .3s ease,opacity .3s ease,transform .34s var(--spring-sheet)}
body.posture-cover.ex-open #btnRefresh,body.posture-cover.ex-open #btnToday{filter:blur(1.6px);opacity:.45}
/* 进入今天页：只保留「今天」钮。刷新/运动不再瞬间消失，而是像被圆形展开“吸走”——
   朝今天钮方向缩小淡出、轻模糊（Telegram 暗色模式按钮的收拢感） */
body.posture-cover #btnRefresh,body.posture-cover #btnExercise{transform-origin:120% 50%}
body.posture-cover.today-open #btnRefresh,body.posture-cover.today-open #btnExercise{
  opacity:0;filter:blur(3px);transform:scale(.42);pointer-events:none;
}
/* 弧动作钮的小文字 */
.ex-panel .ex-btn .ex-label{position:absolute;left:50%;top:calc(100% + 3px);transform:translateX(-50%);font-size:10px;line-height:1.1;color:var(--ink2);white-space:nowrap;pointer-events:none}
/* 点动作：数字徽标弹跳 */
@keyframes nbadge{0%,100%{transform:scale(1)}45%{transform:scale(1.5)}}
.ex-btn.pop .ex-n{animation:nbadge .34s ease}
body.posture-cover .drawer.left{
  left:auto;right:0;transform:translateX(102%);
}
/* 关闭态抽屉/底部面板：去掉漏进屏内的投影。这是外屏右侧那道竖影的真凶——
   #taskDrawer 是 class="drawer"（无 .left），停在屏外右侧，其 -8px 投影整条漏进右边缘；
   .sheet 同理从底部漏影。二者关闭时一律不投影。 */
.drawer:not(.on){box-shadow:none}
.sheet:not(.on){box-shadow:none}
body.posture-cover .drawer.left:not(.on){box-shadow:none}
body.posture-cover .drawer.left.on{transform:translateX(0)}
body.posture-cover .drawer-h{flex-direction:row}/* 外屏抽屉标题栏：不倒序——"设置"在左、关闭在右 */
body.posture-cover.set-open #app,body.posture-cover.sess-open #app{transform:scale(.94)}
/* 对话记录左侧入：主页缩小原点贴左，左边不露缝（与设置贴右互为镜像） */
body.posture-cover.sess-open #app{transform-origin:0 50%}
/* ---- 内屏横屏 / 大窗：左列＝今天页（常驻），右侧＝对话首页；设置改为浮层抽屉 ---- */
/* 列宽参照：iPad 分屏侧栏默认 320pt、HIG 侧栏不低于 320pt；实测今天列 300–360px 均无溢出，
   引号 3 行、健康行 2 行。取 39% → 818 宽时 319px（贴住 320pt 惯例），对话列留 499px ≈ 31 个汉字一行；
   窗口再宽也只到 340px 封顶，窄到 700px 时兜底 300px。 */
body.posture-wide{--wide-left:clamp(300px,39%,340px)}
body.posture-wide #app{margin-left:var(--wide-left);transform:none!important;border-radius:0!important;box-shadow:none!important}
/* wide 下隐藏右轨三个圆钮，但「运动」弧面板(exPanel)也在 rail 内，不能连它一起 display:none——
   否则点左上角运动钮时弧按钮被祖先隐藏，永远出不来（2026-11-23 真机反馈根因）。
   弧面板由 arcOpenFn 用 hidden 属性控制显隐；这里让 rail 容器保持可渲染。 */
body.posture-wide .rail{display:block;position:static;width:0;height:0;overflow:visible}
body.posture-wide .rail > .rail-btn{display:none}
/* 今天列：常驻左侧，圆形展开/收回只在折叠态用，这里一律关掉动画与裁剪 */
body.posture-wide .tpage{
  position:fixed;left:0;top:0;bottom:0;right:auto;width:var(--wide-left);z-index:10;
  visibility:visible;clip-path:none;transform:none;transition:none;
  background:var(--bg);border-right:1px solid var(--line);
  padding-top:calc(env(safe-area-inset-top,0px) + var(--safe-t));
}
body.posture-wide .tpage .tpage-top,body.posture-wide .tpage .tpage-scroll{opacity:1;transform:none}
body.posture-wide .tpage-h{display:flex}
/* 横屏左对齐（Owner 2026-11-23）：标题「今天」与下方名言、板块统一到内容区左缘 16px。
   标题原 padding-left:14、名言因 .thero 额外 4px 落在 20、板块容器 16——三者不齐。 */
body.posture-wide .tpage-h{padding-left:16px}
body.posture-wide .thero{padding-left:0}
/* 对话记录抽屉：标题「对话记录」left=16，搜索框 .sess-tools 原 padding-left:14，
   统一到 16 让标题与紧邻下方内容左对齐。 */
body.posture-wide .sess-tools{padding-left:16px}
body.posture-wide .tpage-scroll{padding-bottom:calc(16px + var(--safe-b))}
/* 设置：横屏下不再是常驻栏，回到可开可关的浮层抽屉。
   2026-11-22 真机反馈修正：原来从左侧滑入，正好把常驻的「今天」列整个盖住；
   而 wide 下右侧操作轨（含今天钮）是隐藏的——抽屉一开，「今天」就既看不见也点不到。
   改为右侧滑入：今天列永远露着，设置与对话列共用右侧空间。 */
body.posture-wide .drawer.left{
  left:auto;right:0;transform:translateX(102%);width:var(--set-w);max-width:360px;z-index:60;
  border-left:1px solid var(--line);border-right:none;box-shadow:-12px 0 40px rgba(20,22,28,.18);
}
/* 关闭态：抽屉停在屏外右侧，其 -12px 左向投影整条漏进对话列右边缘，形成竖灰影。
   照搬外屏竖屏已验证的做法（.drawer:not(.on){box-shadow:none}）——
   这里需要更高特异性压过上面的 box-shadow，让对话页与右侧无缝衔接。 */
body.posture-wide .drawer.left:not(.on){box-shadow:none}
body.posture-wide .drawer.left.on{transform:translateX(0)}
/* 横屏「今天」入口：今天列虽常驻，仍给一个明确可点的入口（关抽屉 + 今天列滚回顶部）。
   wide 下操作轨整条隐藏，没有它用户会卡在"今天在哪"——这是 2026-11-22 反馈的原话。
   放对话列左缘（贴着今天列）：设置抽屉在右侧滑入时也不会盖住它。 */
.wide-today{
  display:none;position:absolute;top:calc(env(safe-area-inset-top,0px) + 8px);left:12px;z-index:12;
  align-items:center;gap:5px;height:30px;padding:0 11px;border-radius:999px;
  background:var(--card);border:1px solid var(--line);color:var(--ink2);
  font-size:12.5px;font-weight:500;
}
.wide-today:active{background:var(--soft)}
body.posture-wide .wide-today{display:inline-flex}
/* 横屏「运动」钮：打开右下放射弧时高亮成主色，和竖屏训练钮打开变×同一语义 */
body.ex-open #wideExercise{background:var(--blue);border-color:var(--blue);color:#fff}
@keyframes wideFlash{0%{box-shadow:inset 0 0 0 2px rgba(77,107,254,0)}30%{box-shadow:inset 0 0 0 2px rgba(77,107,254,.55)}100%{box-shadow:inset 0 0 0 2px rgba(77,107,254,0)}}
.wide-flash{animation:wideFlash .7s ease}
/* 横屏开设置：右栏不缩放不虚化（scale/blur 是外屏推入专用），否则 fixed 今天列会被祖先 transform 拽偏 */
body.posture-wide.set-open #app,body.posture-wide.sess-open #app{transform:none!important;filter:none!important}
body.posture-wide .main-col{max-width:760px;margin:0 auto}
/* ---- 可读行宽：任何姿态下内容不满铺 ---- */
#chat{max-width:760px;margin-left:auto;margin-right:auto;width:100%}
.composer{max-width:760px;margin-left:auto;margin-right:auto}
.drawer.on{transform:translateX(0)}
.drawer-h{
  flex:0 0 auto;height:56px;display:flex;align-items:center;justify-content:space-between;
  /* 2026-11-23 Owner：圆角屏遮挡小字，抽屉标题（含对话记录）放大到 22px */
  padding:0 8px 0 16px;border-bottom:1px solid var(--line);font-weight:600;font-size:22px;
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
/* 回看：手机上从底部升起的整表；桌面居中 */
.modal.rv{align-items:flex-end;padding:0}
.rv-card{max-width:560px;max-height:86vh;border-radius:18px 18px 0 0}
@media (min-width:600px){.modal.rv{align-items:center;padding:24px}.rv-card{border-radius:16px;max-height:80vh}}
.rv-stats{flex:0 0 auto;padding:10px 16px;border-bottom:1px solid var(--line);font-size:12px;color:var(--ink3)}
.rv-stats b{font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}
.rv-body{white-space:normal;padding:2px 16px calc(20px + var(--safe-b))}
.rv-day{margin-top:14px}
.rv-dh{font-size:12px;color:var(--ink3);margin:0 0 4px}
.rv-item{padding:8px 0;border-bottom:1px solid var(--line);display:flex;gap:10px;cursor:pointer}
.rv-item:last-child{border-bottom:0}
.rv-t{flex:0 0 38px;font-size:11.5px;color:var(--ink3);font-variant-numeric:tabular-nums;padding-top:2px}
.rv-x{flex:1;min-width:0;font-size:14px;line-height:1.6;color:var(--ink);white-space:pre-wrap;word-break:break-word}
.rv-empty{font-size:13px;color:var(--ink3);line-height:1.7;padding:18px 0}
/* 今天页「记录」：今天几条 + 回看入口 */
.rec-row{display:flex;gap:10px;padding:7px 0;border-bottom:1px solid var(--line);cursor:pointer}
.rec-row:last-child{border-bottom:0}
.rec-t{flex:0 0 38px;font-size:11.5px;color:var(--ink3);padding-top:2px;font-variant-numeric:tabular-nums}
.rec-x{flex:1;min-width:0;font-size:13.5px;line-height:1.55;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.meta-more{border:0;background:none;color:var(--ink3);font-family:inherit;font-size:15px;line-height:1;padding:0 2px;margin-left:auto;cursor:pointer;letter-spacing:1px}
.meta-more:active{color:var(--ink)}
.und.menu{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}
.und.menu[hidden]{display:none}
.und.menu .und-tag{background:var(--soft)}
.und.menu .und-tag.warn{color:#A44A4A;background:#FCF1F1}
.menu-note{flex-basis:100%;font-size:11px;color:var(--ink3);line-height:1.5;margin-top:2px}
/* 一页小抄 */
.fact-intro{font-size:12px;color:var(--ink3);line-height:1.65;margin:2px 0 10px}
.fact-intro code{background:var(--soft);border-radius:4px;padding:1px 4px;font-size:11.5px}
.fact-row{padding:11px 0;border-bottom:1px solid var(--line)}
.fact-row:last-child{border-bottom:0}
.fact-value{font-size:14px;color:var(--ink);line-height:1.55;white-space:pre-wrap;word-break:break-word}
.fact-keys{font-size:11.5px;color:var(--ink3);margin-top:3px;word-break:break-all}
.fact-meta{font-size:11px;color:var(--ink3);margin-top:2px}
/* 候选预检的建议标签：只用现有细线+小字，不新增颜色体系；adopt 用主色描边、drop 用弱化字 */
.audit-chip{font-size:11px;border:1px solid var(--line);border-radius:999px;padding:1px 7px;margin-right:2px;color:var(--ink2)}
.audit-chip.adopt{color:var(--ink);border-color:var(--ink3)}
.audit-chip.drop{color:var(--ink3)}
.fact-actions{display:flex;gap:8px;margin-top:8px}
.fact-actions .mini-btn{flex:1;padding:7px 0}
.mini-btn.danger{color:var(--red);border-color:rgba(229,72,77,.32)}
.toast{position:fixed;left:16px;right:16px;bottom:calc(54px + var(--safe-b));z-index:70;
  background:#1F2430;color:#fff;border-radius:12px;padding:12px 14px;font-size:13px;
  display:flex;align-items:center;gap:10px;box-shadow:0 8px 24px rgba(0,0,0,.2)}
.toast button{margin-left:auto;background:none;border:0;color:#9DB7FF;font-family:inherit;
  font-size:13px;font-weight:600;cursor:pointer}
/* 任务行 */
.task{display:flex;align-items:flex-start;gap:10px;padding:12px 0;border-bottom:1px solid var(--line)}
.task:last-child{border-bottom:0}
.dot{flex:0 0 auto;width:8px;height:8px;border-radius:50%;margin-top:7px;background:var(--ink3)}
.dot.ok{background:var(--green)}.dot.warn{background:var(--yellow)}.dot.bad{background:var(--red)}
.dq-block{margin-top:12px}.dq-h{font-size:12px;color:var(--ink3);margin:0 0 4px;letter-spacing:.02em}
.duty-card{padding:6px 0 8px;border-bottom:1px solid var(--line)}.duty-card:last-child{border-bottom:0}
.duty-card .quiet{margin-top:3px;padding-left:18px}
.dq-hero{display:flex;align-items:baseline;gap:8px;padding:10px 0 2px}
.dq-big{font-size:34px;font-weight:600;line-height:1;color:var(--ink);font-variant-numeric:tabular-nums}
.dq-cap{font-size:12px;color:var(--ink3)}
.dq-rank{display:inline-flex;flex:0 0 auto;width:18px;height:18px;align-items:center;justify-content:center;border-radius:6px;background:var(--group);color:var(--ink2);font-size:11px;font-weight:600}
.dq-rank.top{background:var(--blue);color:#fff}
.drain-bar{height:6px;border:1px solid var(--line);border-radius:999px;overflow:hidden;margin:2px 0 6px}
.drain-bar i{display:block;height:100%;width:0;background:var(--ink2);transition:width .3s ease}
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
/* ---- 对话记录抽屉：DeepSeek 风格（搜索 + 日期分组 + 单条删除） ---- */
.sess-tools{display:flex;align-items:center;gap:8px;padding:12px 14px 10px}
.sess-search{
  flex:1;min-width:0;display:flex;align-items:center;gap:8px;height:38px;padding:0 11px;
  background:var(--field-face);border-radius:19px;color:var(--ink3);
}
.sess-search svg{width:18px;height:18px;flex:0 0 18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}
.sess-search input{
  flex:1;min-width:0;border:0;background:none;outline:none;color:var(--ink);
  font-family:inherit;font-size:14px;
}
.sess-search input::placeholder{color:var(--ink3)}
.sess-new{
  flex:0 0 38px;width:38px;height:38px;border:0;border-radius:50%;
  color:var(--blue);background:var(--field-face);font-size:22px;line-height:1;cursor:pointer;
}
.sess-new:active{background:rgba(77,107,254,.14)}
/* 日期分组头：DeepSeek 那种灰色小标题 */
.sess-group{padding:14px 16px 6px;font-size:12px;color:var(--ink3)}
.sess-item{
  display:flex;align-items:center;gap:6px;margin:0 8px;padding:10px 10px;border-radius:12px;
  cursor:pointer;border-bottom:0;
}
.sess-item .body{flex:1;min-width:0}
.sess-item.cur{background:rgba(77,107,254,.08)}
.sess-item.cur .sess-title{color:var(--blue);font-weight:var(--fw-strong)}
/* 行尾删除按钮：浅红、常驻、不展开菜单。flex 固定宽度，绝不挤压标题。 */
.sess-del-btn{
  flex:0 0 30px;width:30px;height:30px;display:flex;align-items:center;justify-content:center;
  border:0;border-radius:50%;background:none;color:var(--red);opacity:.55;
  font-size:13px;line-height:1;cursor:pointer;
}
.sess-del-btn:active{background:var(--soft);opacity:1}
.sess-empty{padding:18px 2px;color:var(--ink3);font-size:13px;text-align:center}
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
.q-item{padding:8px 0;border-bottom:1px solid var(--line)}
.q-item:last-child{border-bottom:0}
.q-item .q-row{padding:0;border-bottom:0}
.q-sub{margin:2px 0 0 21px;font-size:11.5px;color:var(--ink3);line-height:1.35}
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
.mini-btn.tint{background:rgba(77,107,254,.10);border-color:transparent;color:var(--blue)}
/* P1-5 确认中心（2026-11-23）：三表统一视图的分级徽章与卡片 */
.cc-imp{display:inline-block;font-size:10px;padding:2px 7px;border-radius:999px;vertical-align:2px;margin-right:5px}
.cc-imp.high{background:rgba(229,72,77,.12);color:var(--red)}
.cc-imp.mid{background:rgba(77,107,254,.10);color:var(--blue)}
.cc-imp.low{background:rgba(31,163,92,.12);color:var(--green)}
.cc-item{border:0.5px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0}
.cc-item-h{font-size:13px;font-weight:var(--fw-strong);color:var(--ink);line-height:1.45}
.cc-item-c{font-size:12px;color:var(--ink2);margin-top:4px;line-height:1.5}
.cc-item-s{font-size:11px;color:var(--ink3);margin-top:4px;line-height:1.5}
.cc-item-a{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.cc-batchbar{display:flex;align-items:center;gap:8px;padding:9px 10px;border:0.5px dashed var(--line);border-radius:12px;margin:8px 0;font-size:12px;color:var(--ink2)}
.cc-batchbar .mini-btn{margin-left:auto}
.ui-row{display:flex;align-items:center;gap:6px;padding:7px 0;border-bottom:1px solid var(--line);font-size:13px}
.ui-row:last-child{border-bottom:0}


/* ================= 高定 UI 规范（10 条） ================= */
:root{
  --fw-strong:500; --fw-body:400;
  --bg:#FFFFFF; --card:#FFFFFF; --raise:#FBFBFC; --float:#FFFFFF;
  --ink:#15171C; --ink2:#5A6172; --ink3:#9AA0AE;
  --line:rgba(20,22,28,.06); --soft:#EFF1F4;
  --spring-sheet:linear(0.0000 0.0%, 0.0733 3.8%, 0.2151 7.7%, 0.3631 11.5%, 0.4947 15.4%, 0.6042 19.2%, 0.6922 23.1%, 0.7616 26.9%, 0.8158 30.8%, 0.8579 34.6%, 0.8905 38.5%, 0.9156 42.3%, 0.9350 46.2%, 0.9500 50.0%, 0.9615 53.8%, 0.9703 57.7%, 0.9772 61.5%, 0.9824 65.4%, 0.9865 69.2%, 0.9896 73.1%, 0.9920 76.9%, 0.9938 80.8%, 0.9952 84.6%, 0.9963 88.5%, 0.9972 92.3%, 0.9978 96.2%, 0.9983 100.0%);
  --spring-tap:linear(0.0000 0.0%, 0.0408 3.8%, 0.1465 7.7%, 0.2932 11.5%, 0.4595 15.4%, 0.6278 19.2%, 0.7843 23.1%, 0.9198 26.9%, 1.0288 30.8%, 1.1092 34.6%, 1.1616 38.5%, 1.1888 42.3%, 1.1946 46.2%, 1.1839 50.0%, 1.1614 53.8%, 1.1318 57.7%, 1.0990 61.5%, 1.0665 65.4%, 1.0366 69.2%, 1.0112 73.1%, 0.9910 76.9%, 0.9764 80.8%, 0.9671 84.6%, 0.9627 88.5%, 0.9622 92.3%, 0.9648 96.2%, 0.9696 100.0%);
}
/* 1) 禁黑框与纯黑：4 层 1-3% 微明度背景 */
body{background:var(--bg)}
.drawer{background:var(--bg)}
.modal-card{background:var(--float)}
/* 2) 输入框聚焦禁描边，改用加深双环（首页输入框 #input 除外：Owner 2026-11-17 定稿，
      首页只要光标，不要第二层蓝框，见文件末尾的输入区规则） */
#key:focus,.fold-body input:focus,.fold-body textarea:focus{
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
.cp{border:0;background:none;padding:0 2px;margin:0;color:var(--ink3);font-family:inherit;font-size:11.5px;cursor:pointer}
.cp.on{color:var(--blue)}
@media (prefers-reduced-motion:reduce){.tk{animation:none}.drawer,.fold-body{transition:none}}
/* 3) 暗色：字重全降 40%（500→300 / 400→300）+ 深底浅字 */
@media (prefers-color-scheme:dark){
  :root{
    --fw-strong:300; --fw-body:300;
    --bg:#000000; --card:#161920; --raise:#1A1E26; --float:#1E222B;
    --ink:#E9EBF0; --ink2:#A7AEBC; --ink3:#6F7787;
    --line:rgba(255,255,255,.075); --soft:#232833;
    --group:#15181F; --sub:#1E222B;
    --btn-face:rgba(255,255,255,0); --btn-rim:rgba(255,255,255,.22); --btn-hi:rgba(255,255,255,.16); --btn-sh:inset 0 -1px 1px rgba(0,0,0,.28); --field-face:#20252F;
    --composer-bg:#161920; --composer-line:rgba(255,255,255,.12);
    --composer-shadow:0 1px 3px rgba(0,0,0,.24),0 4px 14px rgba(0,0,0,.18);
  }
  body{font-weight:300}
  body.set-open,body.sess-open{background:#0B0D11}
  .tcheck{border-color:rgba(255,255,255,.18)}
  .tbadge{background:rgba(255,255,255,.08)}
  .md th{background:#20252F}
}

/* ---- 运动微习惯：右轨计数面板 + 今天区图标行（2026-11-12） ---- */
.rail-btn{
  flex:0 0 44px;width:44px;min-width:44px;height:44px;border-radius:50%;background:var(--card);
  border:1px solid var(--line);box-shadow:0 2px 10px rgba(20,22,28,.06);
  color:var(--ink);padding:0;display:flex;align-items:center;justify-content:center;position:relative;
}
.rail-btn:active{background:var(--soft)}
.rail-btn svg{transform:none;width:22px;height:22px}
/* 非外屏姿态右轨只留设置：健康走今天区图标行。
   运动在 2026-11-23 改为横屏左上角「运动」钮触发（复用 exPanel 右下放射弧），
   故 #exPanel 不再随 #btnExercise/#btnHealth 一起隐藏。 */
body:not(.posture-cover) #btnExercise,body:not(.posture-cover) #btnHealth{display:none}
#btnExercise .ex-done{display:flex;flex-direction:column;align-items:center;line-height:1.05;font-size:13px;font-weight:600;color:var(--blue)}
#btnExercise .ex-done[hidden]{display:none}
#btnExercise .ex-done i{font-style:normal;font-size:10px;font-weight:500;color:var(--ink3)}
.ex-panel{display:flex;flex-direction:column;align-items:center;gap:10px}
.ex-panel[hidden]{display:none}
.ex-btn{
  width:40px;height:40px;border-radius:50%;background:var(--card);border:1px solid var(--line);
  color:var(--ink);padding:0;display:flex;align-items:center;justify-content:center;position:relative;
  transition:transform .15s ease;flex:0 0 auto;
}
.ex-btn:active{transform:scale(.9)}
.ex-btn svg{width:22px;height:22px;transform:none}
.ex-btn .ex-n{
  position:absolute;top:-5px;right:-7px;min-width:17px;height:17px;border-radius:99px;
  background:var(--blue);color:#fff;font-size:10px;font-weight:600;line-height:17px;text-align:center;padding:0 4px;
}
.ex-btn .ex-n[hidden]{display:none}
.ex-btn.pop{animation:expop .3s ease}
@keyframes expop{0%{scale:1}40%{scale:1.14}100%{scale:1}}
#btnExercise.celebrate{animation:excheer .6s ease}
@keyframes excheer{0%{transform:scale(1)}35%{transform:scale(1.18)}70%{transform:scale(.96)}100%{transform:scale(1)}}

/* ---- 今天页简报（2026-11-19）：InstaBox 抓取端推送的外部信息源，存 KV digest:<day>:<source> ---- */
.digest-src{font-size:11px;color:var(--ink3);font-weight:600;margin:10px 2px 2px;letter-spacing:.03em}
.digest-item{border:1px solid var(--line);border-radius:12px;background:var(--card);padding:10px 12px;margin:8px 0}
.digest-meta{font-size:11px;color:var(--ink3);margin-bottom:3px}
.digest-title{display:block;color:var(--ink);font-weight:600;text-decoration:none;font-size:14px;line-height:1.45;word-break:break-all}
.digest-brief{font-size:12.5px;color:var(--ink2);margin-top:4px;line-height:1.5}
/* ===== 今天页（2026-11-13，只增加，不改主页） ===== */
#btnToday{display:none}
body.posture-cover #btnToday{display:flex}
#btnToday.on{background:var(--blue);border-color:var(--blue);color:#fff;box-shadow:0 4px 14px rgba(77,107,254,.28)}
#btnToday.on .dot-badge{display:none}
#btnToday .dot-badge{position:absolute;top:9px;right:9px;width:5px;height:5px;border-radius:50%;background:var(--blue)}
.main-col{position:relative;overflow:hidden}
body.today-open .top{display:none}
.tpage{
  position:absolute;inset:0;background:var(--bg);z-index:14;display:flex;flex-direction:column;
  visibility:hidden;clip-path:circle(0px at 50% 100%);will-change:clip-path;
  /* Telegram 式：匀速铺满（cubic-bezier(.4,0,.2,1)），比 spring 更稳更慢 */
  transition:clip-path .56s cubic-bezier(.4,0,.2,1),visibility .56s;
}
.tpage.on{visibility:visible}
/* 内容随圆形展开“落定”：轻微上浮+放大后再归位，避免整页在圆里硬出现 */
.tpage .tpage-top,.tpage .tpage-scroll{opacity:0;transform:translateY(7px) scale(.985);transition:opacity .22s ease,transform .34s var(--spring-sheet)}
.tpage.on .tpage-top,.tpage.on .tpage-scroll{opacity:1;transform:none;transition-delay:.05s,.05s}
/* 水波晕染：贴在圆形展开边缘的一圈柔光，随半径外扩、随后淡出（不是整页变色） */
@property --rr{syntax:'<length>';inherits:false;initial-value:0px}
#tRipple{position:fixed;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:15;opacity:0;
  background:radial-gradient(circle at var(--rx,50%) var(--ry,100%),transparent calc(var(--rr,0px) - 26px),rgba(77,107,254,.20) var(--rr,0px),transparent calc(var(--rr,0px) + 26px));
  transition:opacity .5s ease,--rr .56s cubic-bezier(.4,0,.2,1);
}
#tRipple.run{opacity:1}
.tpage-scroll{flex:1;min-height:0;overflow-y:auto;padding:4px 16px calc(30px + var(--safe-b))}
/* 顶部名言：不做卡片，直接当页首大字号（iOS 的 title 层级） */
.tpage-h{display:none;align-items:center;justify-content:space-between;flex:0 0 auto;padding:6px 10px 2px 14px}
/* 2026-11-23 Owner：圆角屏会遮挡小字，标题放大到 22px */
.tpage-t{font-size:22px;font-weight:600;color:var(--ink2);letter-spacing:.2px}
.thero{display:block;padding:12px 4px 20px}
.thero-row{display:flex;align-items:flex-start;gap:10px}
.tquote{flex:1;min-width:0;font-size:17px;color:var(--ink);font-weight:600;line-height:1.55;letter-spacing:.1px;text-wrap:pretty}
.tquote:empty{display:none}
.thero .mini-btn{flex:0 0 auto;margin-top:0;border-color:transparent;background:var(--group);color:var(--ink2);padding:5px 10px;border-radius:999px}
/* 模块 = 分组卡：圆角容器 + 留白分隔，不用任何分割线（iOS 26/27 grouped 版式） */
.tsec{background:var(--group);border-radius:24px;padding:14px 15px 13px;margin:0 0 12px;corner-shape:squircle}
/* P5-B 首页四问：每行 = 问题 + 一句结论，点击滚到对应板块 */
.tfour{display:flex;flex-direction:column;gap:2px}
.tfour-row{display:flex;align-items:baseline;gap:8px;padding:7px 4px;border:0;background:none;width:100%;text-align:left;font-family:inherit;color:inherit;border-radius:12px;-webkit-tap-highlight-color:transparent}
button.tfour-row{cursor:pointer}
button.tfour-row:active{opacity:.7}
.tfour-q{flex:0 0 auto;font-size:11.5px;color:var(--ink3);font-weight:600}
.tfour-a{flex:1;min-width:0;font-size:13px;color:var(--ink);line-height:1.45;overflow-wrap:anywhere}
.tfour-a b{font-weight:650}
.tsec-h{display:flex;align-items:center;gap:7px;width:100%;border:0;background:none;padding:0;margin:0 0 10px;font-family:inherit;text-align:left;color:inherit;cursor:default}
button.tsec-h{cursor:pointer;-webkit-tap-highlight-color:transparent}
button.tsec-h:active{opacity:.7}
.tsec-ico{display:flex;width:16px;height:16px;flex:0 0 16px;color:var(--ink3)}
.tsec-ico svg{width:16px;height:16px}
.tlabel{flex:1;min-width:0;font-size:13px;color:var(--ink2);font-weight:600;letter-spacing:.01em}
.tmeta{font-size:11px;color:var(--ink3);font-variant-numeric:tabular-nums}
.tbadge{background:rgba(20,22,28,.06);color:var(--ink2);font-size:11px;border-radius:999px;padding:1.5px 7px;font-weight:600;font-variant-numeric:tabular-nums}
.chev{width:13px;height:13px;flex:0 0 13px;color:var(--ink3);transition:transform .3s var(--spring-sheet)}
.tsec.open .chev{transform:rotate(90deg)}
/* 折叠体：默认收起，height 0 → auto（interpolate-size） */
.tsec-body{display:block;height:0;overflow:hidden;interpolate-size:allow-keywords;transition:height .36s var(--spring-sheet)}
.tsec.open>.tsec-body{height:auto}
.tstats{font-size:15px;color:var(--ink);line-height:1.5;font-weight:500;letter-spacing:-.01em}
.tanalysis{font-size:13px;color:var(--ink2);line-height:1.6;margin-top:6px}
.tsyn-p{font-size:14px;color:var(--ink);line-height:1.55;padding-left:12px;position:relative}
.tsyn-p:before{content:"·";position:absolute;left:2px;color:var(--ink3)}
.ttier{font-weight:600}
.ttier.good{color:var(--green)}
.ttier.mid{color:var(--yellow)}
.ttier.low{color:var(--red)}
.ttier.plain{color:var(--ink3)}
.todo{display:flex;gap:11px;align-items:flex-start;padding:10px 0}
.todo:first-child{padding-top:0}
.todo:last-child{padding-bottom:0}
.todo[hidden]{display:none}
.tcheck{flex:0 0 20px;width:20px;height:20px;border-radius:50%;border:1.2px solid #D3D7E0;background:var(--sub);margin-top:1px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
.tcheck:active{background:var(--soft)}
.tcheck svg{width:12px;height:12px;color:#fff;opacity:0}
.todo.done .tcheck{background:var(--blue);border-color:var(--blue)}
.todo.done .tcheck svg{opacity:1}
.todo.hide{display:none}
.tbody{flex:1;min-width:0}
.ttext{font-size:14px;color:var(--ink);line-height:1.5}
.twhen{font-size:11.5px;color:var(--ink3);margin-top:2px}
.tempty{font-size:13px;color:var(--ink3);padding:0}
.tmore{border:0;background:none;color:var(--ink3);font-family:inherit;font-size:12px;padding:10px 0 0;cursor:pointer}
/* 确认项：灰卡里的白卡，靠层次而不是线来区分 */
.tcard{background:var(--sub);border-radius:16px;padding:12px 13px;margin-top:8px;corner-shape:squircle}
.tcard:first-child{margin-top:0}
.tcard-q{font-size:14px;color:var(--ink);line-height:1.5}
.tcard-w{font-size:11px;color:var(--ink3);margin-top:3px}
.tcard-a{display:flex;gap:7px;margin-top:9px}
.gap{padding:11px 0}
.gap:first-child{padding-top:0}
.gap-kind{font-size:10.5px;color:var(--ink3);letter-spacing:.04em}
.gap-q{font-size:14px;color:var(--ink);line-height:1.5;margin-top:2px}
/* iOS 聚焦输入框时，字号 <16px 会自动放大整页；这里固定 16px 防缩放 */
.gap-a{width:100%;margin-top:8px;padding:9px 11px;border:0;border-radius:12px;background:var(--sub);color:var(--ink);font-family:inherit;font-size:16px}
.gap-actions{display:flex;gap:7px;margin-top:7px}
.recall-tbl{display:flex;flex-direction:column;gap:3px;margin:8px 0 4px}
.recall-tr{display:flex;align-items:center;gap:3px}
.recall-th{flex:0 0 34px;font-size:10px;color:var(--ink3);text-align:right;padding-right:3px}
.recall-td{flex:1 1 0;height:18px;border-radius:4px;opacity:.88}
.recall-gap{padding:10px 0;border-bottom:1px solid var(--line)}
.recall-gap:last-child{border-bottom:0}
.curve-head{font-size:14px;font-weight:600;color:var(--ink);margin:10px 0 4px}
.curve-spark{display:flex;align-items:flex-end;gap:2px;height:52px;margin:8px 0 4px;overflow:hidden}
.curve-bar{flex:1 1 0;min-width:2px;border-radius:2px 2px 0 0;opacity:.85}
.ev-row{display:flex;align-items:flex-start;gap:10px;padding:10px 0;cursor:pointer}
.ev-row+.ev-row{border-top:1px solid var(--line)}
.ev-d{flex:0 0 88px;font-size:12.5px;color:var(--ink2);font-variant-numeric:tabular-nums;line-height:1.45;padding-top:1px}
.ev-t{flex:1;font-size:13.5px;color:var(--ink);line-height:1.5;word-break:break-word}
.ev-chev{flex:0 0 auto;color:var(--ink3);font-size:16px;line-height:1.3}
.ev-when{display:flex;align-items:baseline;gap:8px;font-size:13.5px;color:var(--ink2);font-variant-numeric:tabular-nums;letter-spacing:.01em}
.ev-prec{font-size:10.5px;color:var(--ink3);border:1px solid var(--line);border-radius:999px;padding:1px 8px;line-height:1.5}
.ev-sum{font-size:18px;line-height:1.5;color:var(--ink);margin-top:9px;letter-spacing:-.01em}
.ev-note{font-size:13.5px;line-height:1.72;color:var(--ink2);margin-top:10px;white-space:pre-wrap;word-break:break-word}
.ev-note:empty{display:none}
.ev-evi{margin-top:16px;padding-top:13px;border-top:1px solid var(--line)}
.ev-evi:empty{display:none}
.ev-evi-h{font-size:10.5px;letter-spacing:.08em;color:var(--ink3);margin-bottom:7px}
.ev-src{display:flex;flex-wrap:wrap;gap:5px;font-size:12.5px;color:var(--ink2);line-height:1.6;padding:3px 0}
.ev-src .sc{color:var(--ink);font-weight:600}
.ev-src .sd{color:var(--ink3)}
.ev-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}
.ev-tag{font-size:11px;color:var(--ink3);border:1px solid var(--line);border-radius:6px;padding:2px 9px;line-height:1.5}
/* ── 事件详情弹窗（只作用于 #eventModal，不动其他弹窗）──
   两处必须记住的坑：
   1) .modal-body 全局是 white-space:pre-wrap，块之间的换行符会各渲染成一条约 23px 的真空行，
      板块看着就"空一大块"；这里覆盖成 normal，间距完全由文本自身决定。
   2) .btn 自带 margin-top:12px，在 flex 的 modal-foot 里会把按钮往下顶，需归零。 */
#eventModal{padding:10px}
#eventModal .modal-card{max-width:660px;max-height:min(92vh,880px);position:relative}
#eventModal .modal-h{position:absolute;top:0;right:0;height:auto;padding:8px;border:0;background:none;z-index:2}
#eventModal .modal-h .icon{width:30px;height:30px;border-radius:50%;background:var(--soft);font-size:15px}
#eventModal .modal-body{white-space:normal;padding:14px 18px 2px}
#eventModal .modal-foot{margin-top:12px;padding:10px 14px}
#eventModal .modal-foot .btn{margin-top:0}
/* .btn 自带 width:100%，在 flex 行里会把 flex-basis 撑满整行、把「确认」挤到第二行，
   所以删除键必须显式 width:auto */
#eventModal .modal-foot .btn:first-child{flex:0 0 auto;width:auto;padding:11px 18px}
/* 二次确认态：浅红底加深成实红底白字，明确"再点就真删了" */
#eventModal .modal-foot .btn.armed{background:#A44A4A;color:#fff}
.ev-when{font-size:14px;gap:7px}
/* 首行右侧给浮在卡上的 ✕ 留位，长日期不会被压住 */
#eventModal .ev-when{padding-right:52px}
.ev-prec{font-size:11px;border:0;background:var(--soft);color:var(--ink3);padding:2px 9px;line-height:1.5}
.ev-sum{font-size:19px;line-height:1.45;margin-top:4px}
.ev-note{font-size:13.5px;line-height:1.7;margin-top:7px}
/* 证据来源：改成贴着内容的浅底块，不再用"分割线 + 大 margin"堆出空洞 */
.ev-evi{margin-top:11px;padding:9px 12px;border-top:0;background:var(--soft);border-radius:12px}
.ev-evi-h{margin-bottom:4px}
.ev-src{gap:6px;padding:1px 0;font-size:12.5px;line-height:1.6}
.ev-tags{margin-top:10px}
.ev-tags:empty{display:none}
/* 外屏/大屏：字随窗口一起放大，不是把小卡片居中挂着 */
@media (min-width:700px){
  #eventModal .modal-body{padding:16px 22px 2px}
  .ev-when{font-size:15px}
  .ev-sum{font-size:21px}
  .ev-note{font-size:15px;line-height:1.75}
  .ev-src{font-size:14px}
  .ev-evi-h{font-size:11.5px}
  .ev-tag{font-size:12px}
}
.tstate{font-size:12px;color:var(--ink3);margin-top:6px}
.idea{display:flex;align-items:baseline;gap:10px;padding:9px 0}
.idea:first-child{padding-top:0}
.idea:last-child{padding-bottom:0}
.itext{flex:1;font-size:13.5px;color:var(--ink2);line-height:1.5}
.idate{flex:0 0 auto;font-size:11px;color:var(--ink3);font-variant-numeric:tabular-nums}
.tstatus{display:flex;align-items:center;gap:7px;color:var(--ink3);font-size:11.5px;padding:14px 6px 2px}
.tstatus .dot{width:6px;height:6px;border-radius:50%;background:var(--green);flex:0 0 auto}
.tstatus .dot.bad{background:var(--red)}
.ltoast{
  position:fixed;left:50%;bottom:calc(58px + var(--safe-b));transform:translate(-50%,10px);
  background:rgba(20,22,28,.90);color:#fff;font-size:12.5px;padding:9px 14px;border-radius:999px;
  opacity:0;pointer-events:none;transition:all .2s;z-index:80;white-space:nowrap;
  display:flex;align-items:center;gap:10px;
}
.ltoast.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
.ltoast .undo-btn{border:0;background:none;color:#fff;font-family:inherit;font-size:12.5px;text-decoration:underline;padding:0;cursor:pointer}

/* ===== 2026-11-14 起 UI 使用最新 Web 能力（Safari 26/27）===== */
/* 1) corner-shape：超椭圆方角（更 Apple 的圆角） */
.composer,.bubble,.src-card,.mode-chip,.plus-chip,.rail-btn,.ex-btn,.mini-btn,.send,.tcheck,.btn,.modal-card{corner-shape:squircle}
/* 2) @starting-style：新消息淡入上浮 */
.msg{transition:opacity .28s ease,transform .28s var(--spring-sheet)}
@starting-style{.msg{opacity:0;transform:translateY(6px)}}
/* 3) interpolate-size：折叠块高度平滑到 auto（替代 grid 0fr 技巧） */
html{interpolate-size:allow-keywords}
.fold-body{display:block;height:0;overflow:hidden;padding:0;interpolate-size:allow-keywords;transition:height .34s var(--spring-sheet)}
.fold.open>.fold-body{height:auto}
.fold-inner{padding:0 0 18px}
/* 4) scroll-driven：消息滚出顶部时轻微虚化（不支持则原地不动） */
@keyframes msgExitBlur{from{filter:blur(0)}to{filter:blur(1px)}}
@supports (animation-timeline: view()){.msg{animation:msgExitBlur linear both;animation-timeline:view();animation-range:exit 0% exit 35%}}
/* 5) field-sizing：输入框原生随字长高 */
#input{field-sizing:content}
/* 6) text-box-trim：按字形裁掉上下留白（先用时间/来源这类数字与拉丁文本） */
.meta,.ti .tt{text-box-trim:trim-both;text-box-edge:text}

/* ════════ 2026-11-17 首页改版 · 依据 docs/UI设计规范.md v1.0 ════════ */

/* 形状令牌统一：图标按钮一律圆形，文字按钮一律胶囊，主按钮 14px。
   之前首页同时存在 50% / 999px / 26px / 12px / 10px / 8px 六种圆角，宽窄屏看起来不像同一个 App。 */
.icon{border-radius:50%}
.mini-btn{border-radius:999px}
.btn{border-radius:14px}

/* 安全区：任何视口都吃顶部安全区（standalone、刘海、灵动岛、Duo 外屏都适用，
   旧写法只在 min-width:600px 补，普通 iPhone 宽度下首行会被状态栏压）。 */
:root{--safe-t:env(safe-area-inset-top,0px)}
.main-col{padding-top:var(--safe-t)}
.drawer{padding-top:var(--safe-t)}
.drawer-h{margin-top:0}

/* 玻璃（Liquid Glass 的 regular 变体）：只上功能层，内容层保持实色。
   iOS 27 的三件事都在配方里：背景扩散（blur 22 + saturate）、暗化内缘、上沿高光。 */
:root{
  --glass:color-mix(in srgb,var(--card) 74%,transparent);
  --glass-hi:rgba(255,255,255,.55);
  --glass-lo:rgba(20,22,28,.07);
  --glass-sh:0 10px 30px rgba(20,22,28,.10);
}
@media (prefers-color-scheme:dark){
  :root{--glass:color-mix(in srgb,var(--float) 76%,transparent);--glass-hi:rgba(255,255,255,.14);--glass-lo:rgba(0,0,0,.55);--glass-sh:0 10px 30px rgba(0,0,0,.5)}
}
.modal-card,.sheet,.drawer{
  background:var(--glass);
  -webkit-backdrop-filter:saturate(180%) blur(22px);
  backdrop-filter:saturate(180%) blur(22px);
  box-shadow:inset 0 1px 0 var(--glass-hi),inset 0 -.5px 0 var(--glass-lo),var(--glass-sh);
}
.dock{border-top:0}
/* 注意：.ex-panel 是 position:fixed 的整屏透明容器（放射菜单靠它摆坐标），
   绝不能给它加玻璃底，否则一开运动就整屏铺一层白板。 */
/* toast 保持深色实底（玻璃上放白字会糊），只加背景虚化 */
.ltoast{-webkit-backdrop-filter:blur(12px) saturate(160%);backdrop-filter:blur(12px) saturate(160%)}
/* scroll edge：内容滚到浮层下面时，浮层从玻璃变实（iOS 27 的 toolbar 底衬语义） */
/* Safari 读不到 prefers-reduced-transparency，所以「增强对比度」这条能读的必须读 */
@media (prefers-contrast:more){
  .modal-card,.sheet,.drawer{
    background:var(--card);-webkit-backdrop-filter:none;backdrop-filter:none;
    box-shadow:inset 0 1px 0 var(--glass-hi),0 2px 10px rgba(20,22,28,.10);
  }
}

/* 底部输入区（Owner 2026-11-17 定稿）：首页只有这一个输入框，贴着底部安全区。
   平时一行高，写多少长多少（field-sizing 在下面已开），不写时绝不占第二行；
   聚焦不加任何蓝环——只该有光标，不该有第二层边框。 */
.dock{
  flex:0 0 auto;background:transparent;border-top:0;
  padding:4px 8px calc(6px + var(--safe-b));
}
.composer{
  display:flex;flex-direction:column;align-items:stretch;gap:2px;
  /* 极简档（2026-11-23）：白底 + 1px 细灰边 + 极淡阴影，靠细边和微影勾出轮廓，不用灰底。 */
  background:var(--composer-bg);border:1px solid var(--composer-line);border-radius:16px;
  box-shadow:var(--composer-shadow);
  padding:8px 10px 7px 12px;
  transition:border-color .2s ease,box-shadow .2s ease;
}
/* 模式联动：切到 AI 详答=蓝边淡蓝影，切到回忆=黄边淡黄影；默认极简灰。互斥由 JS 保证。 */
.composer.ai-on{border-color:rgba(77,107,254,.55);box-shadow:0 1px 3px rgba(77,107,254,.06),0 4px 16px rgba(77,107,254,.10)}
.composer.memo-on{border-color:rgba(216,150,20,.55);box-shadow:0 1px 3px rgba(216,150,20,.06),0 4px 16px rgba(216,150,20,.10)}
#input{
  display:block;width:100%;resize:none;border:0;background:transparent;color:var(--ink);
  padding:2px 0;font-family:inherit;
  /* 必须 >=16px：iOS 对小于 16px 的输入框会自动放大页面 */
  font-size:16px;line-height:1.5;
  max-height:110px;min-height:48px;outline:none;
}
#input:focus{outline:none;box-shadow:none;border-color:transparent;background:transparent}
.composer-foot{display:flex;align-items:center;justify-content:space-between;gap:6px}
.composer-toggles{display:flex;align-items:center;gap:6px;min-width:0}
/* AI 详答 / 回忆：输入区下沿两枚胶囊，放输入框前；ON 用主色实心，OFF 透明描边。 */
.ai-toggle{
  flex:0 0 auto;align-self:center;border:1px solid var(--line);border-radius:999px;
  background:transparent;color:var(--ink3);font-family:inherit;font-size:12px;line-height:1;
  padding:7px 9px;cursor:pointer;outline:none;white-space:nowrap;
  -webkit-tap-highlight-color:transparent;transition:background .18s ease,color .18s ease,border-color .18s ease;
}
.ai-toggle[aria-pressed="true"]{background:var(--blue);border-color:var(--blue);color:#fff;font-weight:var(--fw-strong)}
.ai-toggle:active{opacity:.75}
/* AI 详答态：发送键一圈主色光晕，模式一眼可辨，不动整页主题。
   （2026-11-23 按图去掉输入条旁的小字提示：按钮本身已经是状态反馈，不再占横向空间） */
.composer.ai-on .send{box-shadow:0 0 0 3px rgba(77,107,254,.16)}
/* 回忆模式（2026-11-22 Owner 定浅黄）：与详答互斥的第三个开关。
   ON 用琥珀实心 + composer 光晕换黄；按钮文案恒定，靠底色表达状态。 */
.memo-toggle[aria-pressed="true"]{background:var(--yellow);border-color:var(--yellow);color:#fff;font-weight:var(--fw-strong)}
.composer.memo-on .send{box-shadow:0 0 0 3px rgba(216,150,20,.18)}
/* 原版查看弹窗里的正文块：保留逐字换行，别当富文本洗 */
.memo-doc{white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.65;color:var(--ink);
  background:var(--card2,#faf8f2);border:1px solid var(--line);border-radius:12px;padding:12px 14px;
  max-height:52vh;overflow:auto}
.memo-doc .seg{display:block;color:var(--yellow);font-weight:var(--fw-strong);margin-top:10px}
.send{width:32px;height:32px;margin-bottom:1px}
/* 三键改成玻璃按钮：浮在内容之上，blur 才看得见；输入条保持实色胶囊，底部不出现两层色调接缝 */
.rail-btn{
  /* 极致玻璃档（2026-11-17 深夜，Owner 明确"不考虑看字，把透明和玻璃做到极致"）：
     填充彻底不 tint（透过率 100%），材质只剩两件事——26px 扩散 + 边缘折射：
     上沿一条 85% 白高光、下沿一条 6% 暗折射，这就是玻璃断面的亮/暗两侧；
     纯窗口在纯白页面上等于隐形，形状由 10% 细边独自撑住。
     Owner 指示不考虑文字可读性，故不加回 tint；要收回来只动 --btn-face 的 alpha。 */
  background:var(--btn-face);border:1px solid var(--btn-rim);
  -webkit-backdrop-filter:blur(26px) brightness(1.05);backdrop-filter:blur(26px) brightness(1.05);
  box-shadow:inset 0 1px 1px var(--btn-hi),var(--btn-sh);
}
/* 键盘弹出：底部安全区已经在键盘后面，收回去贴键盘上沿；输入框最多四行，剩下的还给内容 */
body.kbd-open .dock{padding-bottom:6px}
body.kbd-open #input{max-height:88px}

/* 外屏紧凑档：Duo 外屏实测视口约 390×520，浮层每省 1px 都是内容 */
@media (max-height:600px){
  .dock{padding:3px 6px calc(4px + var(--safe-b))}
  #input{max-height:96px}
}

/* 事件详情改成原生 <dialog>：顶层渲染不再被 .main-col 的 overflow:hidden 裁切，
   Esc、焦点陷阱、背景遮罩交还给浏览器，我们只负责遮罩的玻璃感 */
dialog.ev-dialog{
  padding:10px;border:0;border-radius:0;background:transparent;color:inherit;font-family:inherit;
  width:100%;height:100%;max-width:none;max-height:none;
}
dialog.ev-dialog[open]{display:flex;align-items:center;justify-content:center}
dialog.ev-dialog::backdrop{
  background:rgba(20,22,28,.34);
  -webkit-backdrop-filter:blur(6px) saturate(140%);backdrop-filter:blur(6px) saturate(140%);
}
</style>
</head>
<body>
<script type="text/javascript">(function(){try{if(location.pathname==='/'||location.pathname==='/index.html'){document.body.classList.add('posture-wide');return;}var w=window.innerWidth||document.documentElement.clientWidth||0;var h=window.innerHeight||1;if(w>=700&&w>h){document.body.classList.add('posture-wide');return;}document.body.classList.add('posture-cover');}catch(e){}})();</script>

<div class="edge-tint edge-tint-r" aria-hidden="true"></div>
<div class="edge-tint edge-tint-b" aria-hidden="true"></div>

<div id="app">
<div id="tRipple" aria-hidden="true"></div>
<div class="main-col">

<button id="wideExercise" class="wide-today wide-ex" style="left:92px" type="button" aria-label="运动" title="运动：俯卧撑 / 深蹲 / 高抬腿">
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/></svg>
  运动
</button>
<button id="wideSess" class="wide-today" type="button" aria-label="对话记录" title="对话记录">
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
  记录
</button>

<main id="chat" class="chat empty-state">
  <div id="empty" class="empty">
    <svg class="brand" viewBox="0 0 180 180" fill="none" aria-hidden="true">
      <path d="M115 47A50 50 0 1 0 139 99" stroke="currentColor" stroke-width="14" stroke-linecap="round"/>
      <circle cx="135" cy="69" r="10" fill="currentColor"/>
    </svg>
    <p class="t">一段新对话。说一句，或问一句；点亮「回忆」，口述会逐字存进原版回忆录。</p>
    <button id="emptyGuide" class="link" type="button">第一次用？看使用说明 →</button>
  </div>
</main>

<div class="dock">
  <div class="ctrlrow">
    <span class="mc-status" id="mcStatus">免费接口</span>
    <span class="spacer"></span>
    <button id="btnPlus" class="plus-chip" type="button" aria-label="更多操作" aria-haspopup="dialog">＋</button>
    <input id="fileInput" type="file" accept=".md,.txt,.csv,.json,.log" multiple style="display:none">
  </div>
  <div class="composer" id="composer">
    <textarea id="input" rows="2" maxlength="2000" placeholder="记一句，或问一句…" enterkeyhint="send"></textarea>
    <div class="composer-foot">
      <span class="composer-toggles">
        <button id="aiToggle" class="ai-toggle" type="button" aria-pressed="false" aria-label="AI 详答开关">AI 详答</button>
        <button id="memoToggle" class="ai-toggle memo-toggle" type="button" aria-pressed="false" aria-label="回忆模式开关">回忆</button>
      </span>
      <button id="send" class="send" type="button" aria-label="发送">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>
      </button>
    </div>
  </div>
</div>

<section id="tpage" class="tpage" aria-hidden="true">
  <div class="tpage-h">
    <span class="tpage-t">今天</span>
    <button id="wideSet" class="icon" type="button" aria-label="设置" title="设置">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h8M18 7h2M4 17h4M12 17h8"/><circle cx="15" cy="7" r="2.3"/><circle cx="9.4" cy="17" r="2.3"/></svg>
    </button>
  </div>
  <div class="tpage-scroll" id="tpageScroll">
    <div class="thero">
      <div class="thero-row">
        <div class="tquote" id="tquote"></div>
        <button id="quoteImportBtn" class="mini-btn" type="button">导入摘抄</button>
      </div>
    </div>

    <!-- P5-B 首页四问：打开这页只答四件事（我最近怎么样/它了解到什么/要我确认什么/什么值得关注）。
         每行一句结论 + 点击跳到对应板块；模型/数据库/任务这类技术账不放主区域。 -->
    <section class="tsec" id="tfourSec">
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.2"/><path d="M12 7.6v.4M12 11v5"/></svg></span>
        <span class="tlabel">四句话</span>
        <span class="tmeta" id="tfourMeta"></span>
      </div>
      <div id="tfourList" class="tfour"></div>
    </section>

    <section class="tsec" id="tsynSec" hidden>
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="3"/></svg></span>
        <span class="tlabel">综合</span>
        <span class="tmeta" id="tsynMeta"></span>
      </div>
      <div class="tanalysis" id="tsynPoints" style="display:flex;flex-direction:column;gap:6px"></div>
    </section>

    <section class="tsec" id="thealthSec">
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-9.4A4 4 0 0 1 12 7a4 4 0 0 1 7 3.6C19 15.6 12 20 12 20Z"/></svg></span>
        <span class="tlabel">健康</span>
        <span class="tmeta" id="thealthMeta"></span>
        <button id="tHealthUpload" class="mini-btn tint" type="button">一键上传</button>
      </div>
      <div class="tstats" id="thealthStats">加载中…</div>
      <div class="tanalysis" id="thealthAnalysis"></div>
      <div class="tstate" id="tstate" hidden></div>
      <div class="ph-focus" id="hFocus" hidden></div>
      <button class="h-more-h" id="hMoreToggle" type="button" aria-expanded="false">日报详情与近 7 天<span aria-hidden="true">›</span></button>
      <div class="tsec-body"><div id="hMore">
        <button id="hAnalyze" class="mini-btn tint" type="button">重新生成日报</button>
        <div id="hReport"></div>
      </div></div>
    </section>

    <section class="tsec" id="trecSec">
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5h11.5L20 8v11.5H5z"/><path d="M8 9h8M8 12.5h8M8 16h5"/></svg></span>
        <span class="tlabel">记录</span>
        <span class="tmeta" id="trecMeta"></span>
        <button id="trecOpen" class="mini-btn tint" type="button">回看</button>
      </div>
      <div id="trecList"></div>
      <div class="tempty" id="trecEmpty" hidden>今天还没记。回到对话，说一句就开始了。</div>
    </section>

    <section class="tsec" id="texerciseSec">
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/></svg></span>
        <span class="tlabel">运动</span>
        <span class="tmeta">昨天</span>
      </div>
      <div class="tstats" id="texercise"></div>
    </section>

    <section class="tsec" id="ttodoSec">
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M8.4 12.4l2.4 2.4 4.8-5"/></svg></span>
        <span class="tlabel">待办</span>
        <span class="tbadge" id="ttodoBadge">0</span>
      </div>
      <div id="ttodoList"></div>
      <div class="tempty" id="ttodoEmpty" hidden>今天没有待办，跟我说“提醒我…”</div>
      <button class="tmore" id="ttodoMore" type="button" hidden></button>
    </section>

    <section class="tsec" id="tcardSec">
      <button class="tsec-h" id="tcardToggle" type="button" aria-expanded="false">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M8.6 12.3l2.3 2.3 4.5-4.9"/></svg></span>
        <span class="tlabel">确认</span>
        <span class="tbadge" id="tcardBadge">0</span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
      </button>
      <div class="tsec-body">
        <div id="tcardList"></div>
        <div class="tempty" id="tcardEmpty" hidden>今天没有要确认的。</div>
        <button class="tmore" id="tcardMore" type="button" hidden></button>
      </div>
    </section>

    <section class="tsec" id="tintSec" hidden>
      <button class="tsec-h" id="tintToggle" type="button" aria-expanded="false">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 1 1-3.2-6.4"/><path d="M12 8v4l2.5 2.5"/></svg></span>
        <span class="tlabel">想问你一件事</span>
        <span class="tmeta" id="tintMeta"></span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
      </button>
      <div class="tsec-body"><div id="tintList"></div></div>
    </section>

    <!-- P4 决策档案：今天页只出现两类——到复盘时间的、最近动的。
         复盘表单六问来自 decisions/questions，判定四选一，AI 不代写。 -->
    <section class="tsec" id="tdecSec" hidden>
      <button class="tsec-h" id="tdecToggle" type="button" aria-expanded="false">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l7 4v6.5c0 3.4-2.9 5.6-7 6.5-4.1-.9-7-3.1-7-6.5V7.5z"/><path d="M9.4 11.8l1.8 1.8 3.4-3.8"/></svg></span>
        <span class="tlabel">决策</span>
        <span class="tmeta" id="tdecMeta"></span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
      </button>
      <div class="tsec-body"><div id="tdecList"></div><div class="tempty" id="tdecEmpty" hidden>还没有决策记录。做过选择（换工作、搬家、大额支出）跟我说一声，就能开始复盘它。</div></div>
    </section>

    <section class="tsec" id="tgapSec" hidden>
      <button class="tsec-h" id="tgapToggle" type="button" aria-expanded="false">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M9.7 9.7a2.3 2.3 0 1 1 3.1 2.1c-.7.3-1 .9-1 1.5"/><circle cx="12" cy="16.7" r=".8" fill="currentColor" stroke="none"/></svg></span>
        <span class="tlabel">几件事</span>
        <span class="tmeta" id="tgapMeta"></span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
      </button>
      <div class="tsec-body"><div id="tgapList"></div></div>
    </section>

    <section class="tsec" id="teventSec" hidden>
      <button class="tsec-h" id="teventToggle" type="button" aria-expanded="false">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/></svg></span>
        <span class="tlabel">确认事件</span>
        <span class="tmeta" id="teventMeta"></span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
      </button>
      <div class="tsec-body"><div id="teventList"></div></div>
    </section>

    <section class="tsec" id="tideasSec" hidden>
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5l1.4 4.1 4.1 1.4-4.1 1.4L12 15.5l-1.4-4.1L6.5 10l4.1-1.4z"/><path d="M18.3 15.2l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z"/></svg></span>
        <span class="tlabel">妙想</span>
        <span class="tmeta">最近 3 条</span>
      </div>
      <div id="tideas"></div>
    </section>

    <section class="tsec" id="tdigestSec" hidden>
      <div class="tsec-h">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h12.5V19H4z"/><path d="M16.5 8.5H20V19h-3.5"/><path d="M7 9h6.5M7 12h6.5M7 15h4"/></svg></span>
        <span class="tlabel">简报</span>
        <span class="tmeta" id="tdigestMeta"></span>
        <button id="tdigestOpen" class="mini-btn tint" type="button">完整页</button>
      </div>
      <div id="tdigestList"></div>
      <div class="tempty" id="tdigestEmpty" hidden>今天还没有简报。早/午/晚的抓取轮次会自动补上。</div>
    </section>

    <section class="tsec" id="tsysSec">
      <button class="tsec-h" id="tsysToggle" type="button" aria-expanded="false">
        <span class="tsec-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></span>
        <span class="tlabel">系统健康</span>
        <span class="tmeta" id="tsysMeta"></span>
        <svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
      </button>
      <div class="hm-metrics" id="tsysMetrics"></div>
      <div class="tsec-body"><div id="tsysLines"></div><div id="tsysJobs" style="margin-top:6px"></div></div>
    </section>

    <div class="tstatus" id="tstatus"></div>
  </div>
</section>
</div><!-- /main-col：内容列，外屏时保持 16:9 -->
<div class="rail">
  <button id="btnToday" class="rail-btn" type="button" aria-label="今天" title="今天">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 9.5h17M8 3.5v3M16 3.5v3"/><circle cx="12" cy="14.5" r="1.3" fill="currentColor" stroke="none"/></svg>
    <span class="dot-badge"></span>
  </button>
  <button id="btnRefresh" class="rail-btn" type="button" aria-label="刷新" title="刷新页面">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v6h-6"/></svg>
  </button>
  <div id="exPanel" class="ex-panel" hidden>
    <button class="ex-btn" type="button" data-kind="pushup" aria-label="俯卧撑" title="俯卧撑">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="4.8" cy="10" r="1.8"/><path d="M6.6 10.9 15.5 13.2M8.2 11.4V18M15.5 13.2 17.8 18M2.5 18h19"/></svg>
      <span class="ex-n" hidden></span>
      <span class="ex-label">俯卧撑</span>
    </button>
    <button class="ex-btn" type="button" data-kind="squat" aria-label="深蹲" title="深蹲">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.2" cy="4.6" r="1.8"/><path d="M12.5 6.6 10 11M10 11h4.6M14.6 11 14 18M11.6 8.2 15.2 9.6M3 18h18"/></svg>
      <span class="ex-n" hidden></span>
      <span class="ex-label">深蹲</span>
    </button>
    <button class="ex-btn" type="button" data-kind="highknee" aria-label="高抬腿" title="高抬腿">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.3" r="1.8"/><path d="M12 6.3v5.5M12 11.8 11 18M12 11.8h3.6l-.5 3.4M12 8.4 9.2 10.2M12 8.4l2.6-1.6M3.5 18h17"/></svg>
      <span class="ex-n" hidden></span>
      <span class="ex-label">高抬腿</span>
    </button>
  </div>
  <button id="btnExercise" class="rail-btn" type="button" aria-label="运动">
    <svg class="ex-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/></svg>
    <svg class="ex-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
    <span class="ex-done" id="exDone" hidden>✓<i id="exDoneN">0</i></span>
  </button>


</div>
</div><!-- /app：推入式抽屉时整体平移的主体 -->

<div id="scrim" class="scrim"></div>
<div id="ltoast" class="ltoast" role="status" aria-live="polite"></div>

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
      <div id="factProp" hidden>
        <div class="dq-h">AI 从档案里找到、且多处对照的候选事实</div>
        <div class="subtle" style="margin:0 0 6px">点「采纳」才会写进小抄；不点就不动。</div>
        <p class="subtle" id="propAuditNote" style="margin:2px 0 8px"></p>
        <div id="propList"></div>
        <details id="propBatch" style="margin-top:8px">
          <summary class="subtle" style="cursor:pointer">批量处理（可撤销）</summary>
          <div class="subtle" style="margin:6px 0">勾选后一次「不用」；批量采纳不提供，需逐条确认。只改候选状态，可回滚。</div>
          <button id="propBatchReject" class="mini-btn" type="button">批量不用（最多 20 条）</button>
        </details>
      </div>
      <div id="factList"></div>
    </div>
  </div>
</div>

<div id="memoModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h"><span>口述回忆录 · 原版</span><span class="mh-actions"><button id="memoExport" class="mini-btn" type="button">导出 .md</button><button id="memoClose" class="icon" type="button" aria-label="关闭">✕</button></span></div>
    <div class="modal-body">
      <div class="fact-intro" id="memoMeta">这是你在「回忆模式」里说过的话的逐字原版。AI 只从这里衍生候选，不改这里一个字。</div>
      <div id="memoDoc" class="memo-doc">加载中…</div>
    </div>
  </div>
</div>

<div id="quoteImportModal" class="modal" aria-hidden="true">
  <div class="modal-card">
    <div class="modal-h"><span>导入摘抄</span><button id="quoteImportClose" class="icon" type="button" aria-label="关闭">✕</button></div>
    <div class="modal-body">
      <div class="fact-intro">直接粘贴一大段。我会按句号 / 问号 / 感叹号 / 分号 / 换行分句，去掉编号和空行；重复的跳过，只存 4–200 字的短句。</div>
      <textarea id="quoteImportText" rows="10" placeholder="把摘抄整段粘贴到这里…"></textarea>
      <div id="quoteImportStatus" class="tempty" style="margin-top:8px"></div>
    </div>
    <div class="modal-foot">
      <button id="quoteImportCancel" class="btn ghost" type="button">取消</button>
      <button id="quoteImportSave" class="btn" type="button">分句保存</button>
    </div>
  </div>
</div>

<div id="reviewModal" class="modal rv" aria-hidden="true">
  <div class="modal-card rv-card">
    <div class="modal-h"><span>回看</span><button id="reviewClose" class="icon" type="button" aria-label="关闭">✕</button></div>
    <div class="rv-stats" id="reviewStats"></div>
    <div class="modal-body rv-body" id="reviewBody"></div>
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

<dialog id="eventModal" class="modal ev-dialog" aria-label="事件详情">
  <div class="modal-card">
    <div class="modal-h"><button id="eventModalClose" class="icon" type="button" aria-label="关闭">✕</button></div>
    <div class="modal-body">
      <div class="ev-when"><span id="evDate"></span><span class="ev-prec" id="evPrec"></span></div>
      <div class="ev-sum" id="evSummary"></div>
      <div class="ev-note" id="evNote"></div>
      <div class="ev-evi" id="evEvi"></div>
      <div class="ev-tags" id="evTags"></div>
    </div>
    <div class="modal-foot">
      <button id="evDel" class="btn danger-soft" type="button">删除这条</button>
      <button id="evConfirm" class="btn" type="button">确认这条</button>
    </div>
  </div>
</dialog>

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
<!-- P5-B：升级记录全文不再随首屏内嵌（曾 65KB JSON 全量下发）。
     只带最新日期（红点离线判定用），点开「升级记录」面板时才拉 /m/api/changelog。 -->
<meta name="lifeos-log-date" content="__LIFEOS_LOG_DATE__">
<div id="plusSheet" class="sheet" aria-hidden="true">
  <div class="sheet-grab"></div>
  <div id="plusSheetBody"></div>
</div>

<aside id="taskDrawer" class="drawer" aria-hidden="true">
  <div class="drawer-h"><span>任务队列</span><button id="taskClose" class="icon" type="button" aria-label="关闭">✕</button></div>
  <div class="task-tabs" role="tablist">
    <button id="tabConfirm" class="task-tab on" type="button" role="tab" aria-selected="true">待确认</button>
    <button id="tabCenter" class="task-tab" type="button" role="tab" aria-selected="false">确认中心</button>
    <button id="tabOpen" class="task-tab" type="button" role="tab" aria-selected="false">待完成</button>
    <button id="tabDone" class="task-tab" type="button" role="tab" aria-selected="false">已完成</button>
  </div>
  <div id="taskList" class="drawer-body"><p class="quiet">加载中…</p></div>
</aside>

<aside id="sessDrawer" class="drawer sess" aria-hidden="true">
  <div class="drawer-h"><span>对话记录</span><button id="sessClose" class="icon" type="button" aria-label="关闭">✕</button></div>
  <div class="sess-tools">
    <div class="sess-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="sessQ" type="search" placeholder="搜索对话内容…" autocomplete="off"></div>
    <button id="sessNew" class="sess-new" type="button" aria-label="新建对话">＋</button>
  </div>
  <div id="sessList" class="drawer-body"><p class="quiet">加载中…</p></div>
</aside>

<aside id="setDrawer" class="drawer left" aria-hidden="true">
  <div class="drawer-h"><span>设置</span><button id="setClose" class="icon" type="button" aria-label="关闭">✕</button></div>
  <div class="drawer-body">
    <div class="set-account"><span class="set-avatar">王</span><span class="set-who"><b>王磊</b><small id="setConnInline">个人空间</small></span></div>
    <div class="set-group">常用</div>
    <div class="fold" id="guideFold">
      <button class="fold-h" type="button" aria-expanded="false" aria-haspopup="dialog"><span>使用说明</span><span class="ext" aria-hidden="true">↗</span></button>
      <div class="fold-body"><div class="fold-inner"><div id="guideBody" class="md"><p class="subtle">加载中…</p></div></div>
      </div>
    </div>

    <div class="fold" id="quotaFold">
      <button class="fold-h" type="button" aria-expanded="false">
        <span>每日额度</span>
        <span class="caret" aria-hidden="true"></span>
      </button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle" id="dailySummary">今天用免费额度跑了哪些「变准」的活。</p>
        <div class="dq-hero" id="dqHero"><span class="dq-big" id="dqBig">—</span><span class="dq-cap" id="dqCap">今日免费调用</span></div>
        <p class="subtle" id="dqHeroNote"></p>
        <div class="dq-block"><div class="dq-h">模型岗位牌（今天干了什么 → 计划干什么 → 还剩多少）</div>
          <div id="dailyDuty"><p class="quiet">展开时加载…</p></div>
        </div>
        <div class="fold" id="dqOrderFold">
          <button class="fold-h" type="button" aria-expanded="false"><span>调度细节（顺序 · 批量 · 进度）</span><span class="caret" aria-hidden="true"></span></button>
          <div class="fold-body"><div class="fold-inner">
        <div class="dq-block"><div class="dq-h">模型调用顺序（↑↓ 可调，从上到下依次尝试）</div>
          <div id="dailyModels"><p class="quiet">展开时加载…</p></div>
        </div>
        <div class="dq-block"><div class="dq-h">后台批量的顺序（不看 ↑↓，按额度排）</div>
          <div id="dailyDrainOrder"><p class="quiet">展开时加载…</p></div>
        </div>
        <button id="dailyRun" class="mini-btn on" type="button">用免费额度跑一轮</button>
        <span id="dailyRunStatus" class="subtle"></span>
        <div class="dq-block"><div class="dq-h">昨天/今天榨额度干了什么</div><div id="dailyJobs"><p class="quiet">展开时加载…</p></div></div>
        <div class="dq-block"><div class="dq-h">额度进度（按单位分开，重置前还剩多少没用）</div>
          <div id="dailyDrain" class="subtle"></div>
        </div>
          </div></div>
        </div>
        <div class="dq-block"><div class="dq-h">等你处理</div><div id="dailyPending"><p class="quiet">展开时加载…</p></div></div>
        <div class="fold" id="dqMoreFold">
          <button class="fold-h" type="button" aria-expanded="false"><span>更多（意图复核 · 洞察）</span><span class="caret" aria-hidden="true"></span></button>
          <div class="fold-body"><div class="fold-inner">
            <div class="dq-block"><div class="dq-h">意图复核准确率</div><div id="dailyIntent"><p class="quiet">展开时加载…</p></div></div>
            <div class="dq-block"><div class="dq-h">夜间体检给的建议（都要你点）</div><div id="dailyFindings"><p class="quiet">展开时加载…</p></div></div>
            <div class="dq-block"><div class="dq-h">最近洞察</div><div id="dailyInsights"><p class="quiet">展开时加载…</p></div></div>
          </div></div>
        </div>
      </div>
      </div>
    </div>

    <div class="set-group">档案与数据</div>
    <div class="fold" id="recallFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>回忆录查漏补缺</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle">你的口述原文 × 事件 × 微信 × 账单 拼成一张人生覆盖表：格子越绿记得越全，越红越该补。点空白格下面的问题，答一句就进档案（和「想问你几件事」同一个入口）。</p>
        <div id="recallStats" class="subtle">展开时加载…</div>
        <div id="recallGrid"></div>
        <div id="recallGaps"></div>
      </div></div>
    </div>
    <div class="fold" id="lifeCurveFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>历程曲线（钱与工作 · 关系亲疏）</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle">账单逐笔与微信条目按年月聚合出来的真实曲线。关系亲疏=每月消息条数（互动量代理指标，不等于感情判断）。数字全部来自你已上传的原文，没有模型推断。</p>
        <div id="moneyCurve"><p class="quiet">展开时加载…</p></div>
        <div id="relationCurve" style="margin-top:10px"><p class="quiet">展开时加载…</p></div>
        <div id="curveDrill" style="margin-top:10px" hidden></div>
      </div></div>
    </div>
    <div class="fold" id="crossLinkFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>多维联动（人物 × 事件 × 微信 × 账单）</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <p class="subtle">以人物档案为锚，把 ±7 天内的事件 / 微信 / 账单配成候选关系——这是「整合整理」的第一步。全部是候选，你点头才算数；时间邻近≠因果。</p>
        <button id="crossBuildBtn" class="mini-btn" type="button">生成候选关系</button>
        <div id="crossRel" style="margin-top:8px"><p class="quiet">展开时加载…</p></div>
        <div id="crossHealth" style="margin-top:12px"></div>
      </div></div>
    </div>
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
        <input id="upCategory" type="text" placeholder="分类（微信 / 账单 / 回忆录…）" value="回忆录" list="catList" autocomplete="off">
        <datalist id="catList">
          <option value="微信"></option><option value="OCR"></option><option value="Google分析"></option>
          <option value="账单"></option><option value="财务"></option><option value="小红书"></option>
          <option value="健康"></option><option value="精神世界"></option><option value="回忆录"></option>
          <option value="地理"></option><option value="深化档案"></option><option value="日常记录"></option>
          <option value="照片深度"></option><option value="Apple老账号"></option><option value="便签"></option>
          <option value="足迹"></option><option value="时间线"></option><option value="画像"></option>
        </datalist>
        <input id="upOccurred" type="text" placeholder="事发时间（如 2011 年，可留空）">
        <button id="upPick" class="btn" type="button">选择文件并上传</button>
        <div id="upStatus" class="subtle"></div>
      </div>
      </div>
    </div>

    <div class="fold" id="bigFold">
      <button class="fold-h" type="button" aria-expanded="false"><span>电脑任务</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner"><div id="bigTasks"></div></div>
      </div>
    </div>

    <div class="set-group">事实与洞察</div>
    <div class="fold" id="factFold">
      <button class="fold-h" type="button" aria-expanded="false" aria-haspopup="dialog"><span>一页小抄</span><span class="ext" aria-hidden="true">↗</span></button>
      <div class="fold-body"><div class="fold-inner"><p class="subtle">打开管理你的核心事实（0 token 直答的来源）。</p></div>
      </div>
    </div>

    <div class="fold" id="insightFold" style="display:none">
      <button class="fold-h" type="button" aria-expanded="false"><span>模型洞察</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner">
        <div id="insightKinds" style="display:flex;gap:6px;flex-wrap:wrap"></div>
        <div id="insightList" style="margin-top:10px"></div>
        <button id="insightGen" class="btn" type="button">重新生成全部</button>
        <p class="subtle">全部由统计算出，不调用模型、不消耗额度。</p>
      </div>
      </div>
    </div>

    <div class="fold" id="timelineFold" style="display:none">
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
    <div class="fold" id="moduleFold" style="display:none">
      <button class="fold-h" type="button" aria-expanded="false"><span>模块开关</span><span class="caret" aria-hidden="true"></span></button>
      <div class="fold-body"><div class="fold-inner"><div id="moduleSwitches"></div></div>
      </div>
    </div>

    <div class="fold" id="uiFold" style="display:none">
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
        <button id="keyCopy" class="link" type="button">复制当前手机密钥</button>
        <button id="keyClear" class="link" type="button">清除本机密钥</button>
        <div id="keyCopyStatus" class="subtle"></div>
      </div>
      </div>
    </div>

    <div class="set-group">高级 · 实验室</div>

    <p id="conn" class="conn-line">未连接</p>
    <p id="verLine" class="ver"></p>
  </div>
</aside>

<script>
(function () {
  // 版本自愈：iOS「添加到主屏幕」会忽略 no-store 长期缓存旧快照。
  // 每次加载都比对 /m/version；不一致就带 ?b= 强制换一次。用 ?b= 做重定向环保护，避免死循环。
  var BUILD = '__LIFEOS_BUILD__';
  try {
    var bm = location.search.match(/[?&]b=([^&]*)/);
    var cameFrom = bm ? decodeURIComponent(bm[1]) : '';
    fetch('/m/version', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.build && d.build !== BUILD && d.build !== cameFrom) {
          var extra = location.search
            ? (location.search + '&b=' + encodeURIComponent(d.build))
            : ('?b=' + encodeURIComponent(d.build));
          location.replace('/m' + extra);
        }
      })
      .catch(function () {});
  } catch (e) {}
})();

(function () {
  'use strict';

  // P5-B 升级记录改按需加载：65KB 全文不再随首屏下发，点开面板才拉 /m/api/changelog。
  // 离线保障仍在：该端点读的是 Worker 打包常量（不碰 D1）——2026-11-05 那天
  // D1 读额度打满问答全 503，/m/api/changelog 照样能出，当时靠内嵌是因为整页都要离线；
  // 现在只要红点判定离线可用即可（最新日期走下面的 meta，不联网）。
  var CHANGELOG_DATA = null; // 打开过才填充，会话内缓存
  var LOG_LATEST = (function () {
    try {
      var m = document.querySelector('meta[name="lifeos-log-date"]');
      return m ? (m.getAttribute('content') || '') : '';
    } catch (e) { return ''; }
  })();

  var KEY_STORE = 'lifeos_key_v1';
  var MODEL_STORE = 'lifeos_model_pref_v1';
  var MASK_STORE = 'lifeos_mask_v1';
  var MOD_STORE = 'lifeos_modules_v1';
  var SESSION_STORE = 'lifeos_session_v1';
  var MASK_MODULE = { intimate: 'intimate', bazi: 'bazi', socratic: 'socratic', analyst: 'socratic' };
  var CHAT_STORE = 'lifeos_chat_v1';
  var AI_MODE_STORE = 'lifeos_ai_mode_v1';
  var MEMO_MODE_STORE = 'lifeos_memo_mode_v1';
  var chatHistory = [];
  // 2026-11-22 启动即空白新会话：不再从 localStorage 读回上次对话。
  // 旧键 lifeos_chat_v1 仍会被 saveChat 当"当前会话镜像"写入（从历史会话点开时的
  // 渲染缓存路径不变），但冷启动一律当新会话——旧内容去「对话记录」里找。

  var $ = function (id) { return document.getElementById(id); };
  var chat = $('chat'), empty = $('empty'), input = $('input'), sendBtn = $('send');
  var aiToggleBtn = $('aiToggle');
  var memoToggleBtn = $('memoToggle');
  var taskList = $('taskList'), scrim = $('scrim');
  var taskDrawer = $('taskDrawer'), setDrawer = $('setDrawer');
  var sessDrawer = $('sessDrawer'), sessList = $('sessList');
  // 底部面板遮罩与当前面板：提前到 DOM 引用区初始化。首屏若直接是内屏宽栏，
  // applyPosture() 会先调 closeDrawers()→closeSheets()，那时 sheetScrim 若尚未赋值
  // 会抛 TypeError 并中断整个主初始化（聊天/运动/面板全失效）。2026-11-12 修复。
  var sheetScrim = $('sheetScrim'), openSheet = null;

  var activeKey = '';
  var modelPref = 'auto';
  var maskPref = 'default';
  var aiMode = false;
  var memoMode = false;
  var busy = false;
  // 跨设备会话号：本机第一次打开时生成，之后换手机 / 电脑都用它把聊天拉回来。
  var sessionId = '';

  try { activeKey = localStorage.getItem(KEY_STORE) || ''; } catch (e) {}
  try { modelPref = localStorage.getItem(MODEL_STORE) || 'auto'; } catch (e) {}
  try { maskPref = localStorage.getItem(MASK_STORE) || 'default'; } catch (e) {}
  try { aiMode = localStorage.getItem(AI_MODE_STORE) === '1'; } catch (e) {}
  try { memoMode = localStorage.getItem(MEMO_MODE_STORE) === '1'; } catch (e) {}
  // 详答与回忆互斥（回忆优先级高）：老 localStorage 里两个都为 1 时不能双开。
  if (memoMode) aiMode = false;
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

  function setConn(text) {
    $('conn').textContent = text;
    var inline = $('setConnInline');
    if (inline) inline.textContent = text;
  }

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
        // 回执信息必须一起存：不然刷新后「已存 · 时间」和分类标签会退回猜的。
        return { r: m.r, t: String(m.t || '').slice(0, 8000), meta: String(m.meta || '').slice(0, 200),
          und: String(m.und || '').slice(0, 120), uq: String(m.uq || '').slice(0, 300),
          inbox: String(m.inbox || '').slice(0, 64), saved: String(m.saved || '').slice(0, 40),
          doc: String(m.doc || '').slice(0, 64), it: String(m.intent || '').slice(0, 16),
          rk: String(m.recordKind || '').slice(0, 16), rev: m.rev ? 1 : 0,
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
  function clearDragStyles() {
    var app = $('app');
    app.style.transform = ''; app.style.borderRadius = ''; app.style.boxShadow = '';
    app.style.filter = ''; app.style.webkitFilter = ''; app.style.transformOrigin = '';
    // 两个抽屉都要清：手势只拖其中一个，但入口切换时必须保证另一个也不留 inline transform。
    // 残留的 inline transform 优先级高于 .on/.left/.sess 的 class，会让抽屉卡住、关不掉。
    setDrawer.style.transform = ''; setDrawer.style.transition = '';
    sessDrawer.style.transform = ''; sessDrawer.style.transition = '';
    scrim.style.opacity = ''; scrim.style.pointerEvents = '';
  }
  var drawerOpenedAt = 0;
  function openDrawer(d) {
    clearDragStyles();
    drawerOpenedAt = Date.now();
    d.classList.add('on');
    d.setAttribute('aria-hidden', 'false');
    // 设置/对话记录：激活 scrim 作为「点外部关闭」的点击层，但用 CSS 让它透明（保留景深、不加深色遮罩）。
    // 透明遮罩 + 点击层两全：scrim z=30 在抽屉 z=60 之下，点抽屉不会误关。
    if (d === setDrawer) document.body.classList.add('set-open');
    else if (d === sessDrawer) document.body.classList.add('sess-open');
    scrim.classList.add('on');
  }
  function closeDrawers() {
    clearDragStyles();
    [taskDrawer, setDrawer, sessDrawer].forEach(function (d) {
      d.classList.remove('on');
      d.setAttribute('aria-hidden', 'true');
    });
    scrim.classList.remove('on');
    document.body.classList.remove('set-open');
    document.body.classList.remove('sess-open');
    closeSheets();
  }
  scrim.addEventListener('click', closeDrawers);
  $('taskClose').addEventListener('click', closeDrawers);
  $('sessClose').addEventListener('click', closeDrawers);
  $('wideSet').addEventListener('click', function () { openDrawer(setDrawer); });
  // 横屏「运动」钮（2026-11-23）：今天列已常驻，顶部不再需要「今天」入口。
  // 这里复用竖屏训练弧的同一套 exPanel/exRender/exTap，只是换成右下放射、圆心在左上角此钮。
  // 注意：真正的 arcOpenFn 绑定在下面运动模块里（同一 IIFE，函数声明已提升），此处直接调用。
  $('wideExercise').addEventListener('click', function () {
    closeDrawers();
    if (typeof arcToggleFn === 'function') arcToggleFn($('wideExercise'));
  });
  // 横屏「记录」钮：对话记录抽屉入口（wide 下手势禁用，没有它就翻不到历史会话）。
  $('wideSess').addEventListener('click', function () {
    closeDrawers();
    openDrawer(sessDrawer);
    sessList.dataset.loaded = '';
    loadSessList();
  });
  $('setClose').addEventListener('click', closeDrawers);
  // 兜底：iOS 对透明 scrim 的命中偶发失灵，点在任何「已打开的抽屉」之外就关闭。
  // 用 click 的坐标判定，不依赖 scrim 是否被命中；点抽屉内部（含列表项/按钮）不受影响。
  document.addEventListener('click', function (e) {
    if (!document.body.classList.contains('set-open') &&
        !document.body.classList.contains('sess-open')) return;
    // 刚打开的那一下 click 会冒泡到 document，别把刚开的抽屉又关了。
    if (Date.now() - drawerOpenedAt < 350) return;
    var t = e.target;
    if (t && t.closest && t.closest('.drawer.on')) return;  // 点在抽屉里，不关
    closeDrawers();
  });

  // ---------- 姿态：narrow 窄屏 / cover 外屏 / wide 内屏横屏 ----------
  // Apple HIG（iPhone Duo）：折叠态工具栏置侧边、内容保 16:9；展开横屏用常驻侧栏。
  // 只认视口几何，不嗅探机型；姿态切换只换 class，不重建 DOM（连续性）。
  // 姿态判定：不依赖 matchMedia 的 aspect-ratio。
  // iOS Safari 的 media 宽高与 innerWidth 不一致，会把 373×580 的外屏算成窄屏
  // （2026-11-12 真机反馈后改）。这里直接用 innerWidth + screen 长宽比在 JS 里判，
  // 和 diag 读到的数一致；MQ_WIDE/MQ_COVER 仅留给诊断浮层做对照，不参与判定。
  var MQ_WIDE = mql('(min-width:700px)');
  var MQ_COVER = mql('(orientation:portrait) and (min-width:360px) and (max-width:599px) and (min-aspect-ratio:3/5)');
  function mql(q) {
    if (window.matchMedia) return window.matchMedia(q);
    return { matches: false, addEventListener: function () {}, addListener: function () {} };
  }
  function screenAspect() {
    var sw = (window.screen && window.screen.width) || 0;
    var sh = (window.screen && window.screen.height) || 0;
    if (sw > 0 && sh > 0) return sw / sh;
    return (window.innerWidth || 1) / (window.innerHeight || 1);
  }
  function posture() {
    // 电脑版（根路径，2026-11-22 Owner 定）：无论窗口多大都锁横屏双栏。
    // 首帧脚本已按 URL 加过 posture-wide，这里必须同口径，否则 resize 一触发就被几何判定打回 cover。
    try {
      var pn = location.pathname;
      if (pn === '/' || pn === '/index.html') return 'wide';
    } catch (e) {}
    var w = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
    var h = window.innerHeight || 1;
    // 内屏横 / 大窗：横屏且够宽 → 独立宽栏（后续单独调）
    if (w >= 700 && w > h) return 'wide';
    // 其余竖屏（外屏 + 内屏竖 + 普通竖屏）统一走外屏形态：右下轨 + 左滑设置 + 满宽
    return 'cover';
  }
  // 首页顶部两条提示（外屏挤窄提示、今日一句条）已按 Owner 2026-11-17 要求彻底移除。
  var lastPosture = '';
  function applyPosture() {
    var p = posture();
    lastPosture = p;
    document.body.classList.toggle('posture-cover', p === 'cover');
    document.body.classList.toggle('posture-wide', p === 'wide');
    // 注意：applyPosture 在初始化时就会跑，那时 var tpage（第 4400 行附近）还没赋值，
    // 所以这里必须就地取元素，不能引用那个变量——引用过一次的后果是整屏空白。
    var tp = document.getElementById('tpage');
    if (p === 'wide') {
      // 左列固定是今天页：清掉圆形展开留下的内联样式，直接常驻显示
      closeDrawers();
      if (tp) {
        tp.style.clipPath = ''; tp.style.transition = '';
        tp.classList.add('on');
        tp.setAttribute('aria-hidden', 'false');
      }
      tLoad();
    } else {
      // 回到外屏/内屏竖：今天页恢复"按需覆盖"，不残留横屏的常驻状态
      if (tp) {
        tp.style.clipPath = ''; tp.style.transition = '';
        tp.classList.remove('on');
        tp.setAttribute('aria-hidden', 'true');
      }
      if (!setDrawer.classList.contains('on')) setDrawer.setAttribute('aria-hidden', 'true');
    }
    exRender();
  }
  // 姿态只在窗口尺寸真正变化时重算：iOS 工具栏收放 / 旋转 / 分屏 / 缩放。
  // matchMedia 的 change 在外屏上不会因 Safari 控件出现而触发，所以不再用它驱动。
  function reflowPosture() {
    var p = posture();
    if (p !== lastPosture) applyPosture();
  }
  window.addEventListener('resize', reflowPosture);
  window.addEventListener('orientationchange', function () { setTimeout(applyPosture, 260); });
  if (window.visualViewport && window.visualViewport.addEventListener) {
    try { window.visualViewport.addEventListener('resize', reflowPosture); } catch (e) {}
  }
  applyPosture();

  // ---------- 键盘让位（2026-11-17；2026-11-23 重写，彻底修 iOS 26/27 键盘收回白条）----------
  // 背景：body 用 100dvh 布局。iOS 26/27 有已知 bug——键盘收回后 dvh 卡在收缩值不恢复、
  // visualViewport.offsetTop 也不复位（Apple 论坛 thread/800125、800154），
  // 于是 dock 贴着"收缩后的 body 底"，下方露出一大片白（Owner iOS 27 真机截图实证）。
  // 之前只修 focus 信号 + scrollTo 无效，因为 dvh 本身没恢复。
  // 彻底方案：JS 接管 body 高度（不再只信 CSS dvh）——
  //   1) 无键盘时记录"基准高度" baseH（只在 !focused 时更新，避免被键盘收缩值污染）；
  //   2) 聚焦：body 高度锁到 vv.height（贴住键盘上沿）；
  //   3) 失焦：把 body 高度显式恢复 baseH 并强制 reflow，破掉卡住的 dvh；
  //   4) 多延时档（0/80/300ms）兜底 iOS 键盘动画的异步收尾。
  (function keyboardChrome() {
    var vv = window.visualViewport;
    var focused = false;
    var baseH = (vv && vv.height) || window.innerHeight || 0;
    var BASE_KEY = 'lifeos_viewport_base_h';
    try {
      var saved = parseInt(localStorage.getItem(BASE_KEY), 10);
      // 只接受合理值：太小的（可能是上次键盘态存的收缩值）丢弃
      if (saved > 300) baseH = saved;
    } catch (e) {}

    function isChatInput(t) {
      return t && (t.id === 'input' || t.tagName === 'TEXTAREA');
    }
    function setH(h) {
      document.body.style.setProperty
        ? document.body.style.setProperty('--app-h', h ? (h + 'px') : '')
        : (document.body.style.height = h ? (h + 'px') : '');
    }
    function openKb() {
      focused = true;
      document.body.classList.add('kbd-open');
      setH(vv ? vv.height : 0);
    }
    function closeKb() {
      focused = false;
      document.body.classList.remove('kbd-open');
      // 恢复基准高度：先清 inline，再显式设回 baseH 触发同步重排（破 iOS 卡住的 dvh）。
      var stages = [0, 80, 300];
      stages.forEach(function (delay) {
        setTimeout(function () {
          if (focused) return; // 用户又聚焦了，别覆盖
          try { if (vv && vv.offsetTop > 0 && vv.scrollTo) vv.scrollTo(vv.offsetLeft, 0); } catch (e) {}
          window.scrollTo(0, 0);
          setH(baseH);
          void document.body.offsetHeight; // 强制重排，让新高度生效
        }, delay);
      });
    }
    function onFocusIn(e) { if (isChatInput(e.target)) openKb(); }
    function onFocusOut(e) { if (isChatInput(e.target)) closeKb(); }
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);

    // 只在没有键盘时更新基准高度（旋转/工具栏收放/分屏也会变，需要跟着更新）。
    function rememberBase() {
      if (focused || !vv) return;
      var h = vv.height;
      if (h > 300 && Math.abs(h - baseH) > 24) {
        baseH = h;
        try { localStorage.setItem(BASE_KEY, String(h)); } catch (e) {}
        setH(baseH);
      }
    }
    window.addEventListener('resize', rememberBase);
    if (vv && vv.addEventListener) vv.addEventListener('resize', rememberBase);
    // 冷启动：把基准高度写进 CSS 变量，保证第一帧就对齐真实视口。
    setH(baseH);
  })();

  // ---------- 滑动手势：设置右缘左滑、对话记录左缘右滑（两侧镜像，分区明确） ----------
  // 设置(setDrawer)：外屏右缘左滑开、内屏左缘右滑开（跟按钮/空间一致性，保持原样）。
  // 对话(sessDrawer)：固定左缘右滑开、左滑关，与外屏设置方向相反；两个抽屉分列两侧互不抢手势。
  // 跟手 + 速度吸附不变；宽屏常驻侧栏时手势退场。
  (function () {
    var app = $('app');
    var sx = 0, sy = 0, lx = 0, lt = 0, vel = 0, mode = null, p = 0, active = null;
    var EDGE = 44; // 触发边缘带宽：比全屏判定更克制，避免误触
    function width() { return Math.min(window.innerWidth * 0.78, 300); }
    // 每个抽屉的开合方向：+1 = 右滑开（左缘），-1 = 左滑开（右缘）
    function signFor(d) {
      if (d === sessDrawer) return 1;   // 对话：固定左缘右滑
      return -1;                        // 设置：右缘左滑（cover 现状 + wide 新改右入，一致）
    }
    function openClass(d) { return d === sessDrawer ? 'sess-open' : 'set-open'; }
    function isOpen(d) { return document.body.classList.contains(openClass(d)); }
    function blocked() {
      return busy || posture() === 'wide' ||
        document.querySelector('.modal.on') || document.querySelector('.sheet.on');
    }
    function interactive(t) {
      return t && t.closest && t.closest('input,textarea,select,button,a,.fold-h,.rail,.dock');
    }
    function paint(prog) {
      // 主页随手指缩小 + 逐渐模糊（景深）；当前抽屉滑入；不刷遮罩、不加投影
      var s = signFor(active), base = s === -1 ? 102 : -102;
      // 缩放原点必须和松手后 class 态一致，否则原点会瞬间跳变、主页"弹一下"：
      // 对话记录左入(s=+1) → 原点贴左 0%；设置右入(s=-1) → 原点贴右 100%。
      app.style.transformOrigin = (s === 1 ? '0% 50%' : '100% 50%');
      app.style.transform = 'scale(' + (1 - 0.06 * prog).toFixed(4) + ')';
      var bl = (5 * prog).toFixed(2) + 'px';
      app.style.filter = 'blur(' + bl + ')'; app.style.webkitFilter = 'blur(' + bl + ')';
      active.style.transform = 'translateX(' + (base * (1 - prog)).toFixed(2) + '%)';
    }
    document.addEventListener('touchstart', function (e) {
      if (blocked() || e.touches.length !== 1) { mode = null; return; }
      var t = e.touches[0];
      sx = lx = t.clientX; sy = t.clientY; lt = Date.now(); vel = 0; p = 0;
      mode = 'maybe'; active = null;
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (mode === null || mode === 'no' || e.touches.length !== 1) return;
      var t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (mode === 'maybe') {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.25) {
          if (Math.abs(dy) > 14) mode = 'no';   // 先竖滑 = 滚动，不接管
          return;
        }
        // 优先级：若已有抽屉打开，所有水平滑动都只操作那个开着的抽屉（把开关收进同一个抽屉），
        // 绝不因为起点落在另一侧边缘就弹出另一个抽屉（设置开着时右滑弹出对话记录就是这么来的）。
        var setOpen = document.body.classList.contains('set-open');
        var sessOpen = document.body.classList.contains('sess-open');
        if (setOpen || sessOpen) {
          active = setOpen ? setDrawer : sessDrawer;   // 同时开时以设置为准（正常只会开一个）
        } else {
          // 都关着：按起点边缘决定开哪个。右缘=设置（右侧右入），左缘=对话记录（左侧左入）。
          var vw = window.innerWidth;
          if (sx > vw - EDGE) active = setDrawer;
          else if (sx < EDGE) active = sessDrawer;
          else { mode = 'no'; return; }
        }
        var open = isOpen(active), s = signFor(active);
        if (open) {
          // 已打开：任意方向的水平滑动都算"关闭"意图，跟手把当前抽屉推出去。
          mode = 'close';
        } else if (dx * s > 0 && !interactive(e.target)) {
          mode = 'open';
        } else { mode = 'no'; }
        if (mode === 'no') { active = null; return; }
        document.body.classList.add('dragging');
      }
      if (e.cancelable) e.preventDefault();
      var now = Date.now(), dt = now - lt;
      if (dt > 0) vel = 0.8 * vel + 0.2 * ((t.clientX - lx) / dt);
      lx = t.clientX; lt = now;
      var w = width(), s2 = signFor(active);
      p = mode === 'open' ? Math.max(0, Math.min(1, dx * s2 / w))
                          : Math.max(0, Math.min(1, 1 + dx * s2 / w));
      paint(p);
    }, { passive: false });
    function finish() {
      if (mode !== 'open' && mode !== 'close') { mode = null; active = null; return; }
      document.body.classList.remove('dragging');
      var s = signFor(active), cls = openClass(active);
      // 位置阈值 + 速度阈值：快扫即使幅度小也吸附到位
      var goOpen = mode === 'open' ? (p > 0.35 || vel * s > 0.4) : (p > 0.65 && vel * s > -0.4);
      // 先把目标交给类（不跳帧），下一帧再清内联：抽屉从当前手指位置平滑过渡到目标
      active.style.transition = '';
      if (goOpen) {
        drawerOpenedAt = Date.now();
        document.body.classList.add(cls);
        active.classList.add('on');
        active.setAttribute('aria-hidden', 'false');
        // 对话记录手势打开：每次都刷新列表（删除/新建后进来是最新的，不再只看首次加载）
        if (active === sessDrawer) { sessList.dataset.loaded = ''; loadSessList(); }
      } else {
        active.classList.remove('on');
        active.setAttribute('aria-hidden', 'true');
        document.body.classList.remove(cls);
      }
      // 手势收尾必须和按钮入口走同一套完整清理：两个抽屉的 inline transform/transition 全清，
      // 否则残留的内联 transform 会压过 .on class，造成"显示不全 / 关不掉 / 状态不一致"。
      function resetInline() {
        setDrawer.style.transform = ''; setDrawer.style.transition = '';
        sessDrawer.style.transform = ''; sessDrawer.style.transition = '';
        app.style.transform = ''; app.style.borderRadius = ''; app.style.boxShadow = '';
        app.style.transformOrigin = '';
        app.style.filter = ''; app.style.webkitFilter = '';
        scrim.style.opacity = ''; scrim.style.pointerEvents = '';
      }
      requestAnimationFrame(function () {
        requestAnimationFrame(resetInline);
      });
      mode = null; active = null;
    }
    document.addEventListener('touchend', finish, { passive: true });
    document.addEventListener('touchcancel', finish, { passive: true });
  })();

  // ---------- AI 模式收成「自动免费池」：不再手动选模型/角色（2026-11-14 所有者决定）----------
  // 意图判断才是主路；手动选模型既落后，又把付费模型摆到「严格免费」的产品里。
  // 底部只留一个静态状态；发给服务端的偏好固定 auto + default。
  function renderModeChip() {
    var s = $('mcStatus');
    if (s) s.textContent = '免费接口 · 自动';
  }

  // AI 详答两态开关：只切内容深度，不切模型/角色（模型仍走自动免费池）。
  function renderAiToggle() {
    if (!aiToggleBtn) return;
    aiToggleBtn.setAttribute('aria-pressed', aiMode ? 'true' : 'false');
    // 按图文案恒定：状态靠底色 + aria-pressed，不再把「· 开」拼进胶囊（2026-11-23）
    input.placeholder = aiMode ? '问一句，联网检索后详答…' : '记一句，或问一句…';
    var composer = $('composer');
    if (composer) composer.classList.toggle('ai-on', aiMode);
  }
  // 回忆模式开关（2026-11-22）：与 AI 详答互斥。ON 时输入不再进对话/检索，
  // 而是逐字追加进「lifeos 口述回忆录.md」原版（memoir/say），回执只报段数与字数。
  function renderMemoToggle() {
    if (!memoToggleBtn) return;
    memoToggleBtn.setAttribute('aria-pressed', memoMode ? 'true' : 'false');
    var composer = $('composer');
    if (composer) composer.classList.toggle('memo-on', memoMode);
    if (aiToggleBtn) {
      aiToggleBtn.setAttribute('aria-pressed', aiMode ? 'true' : 'false');
      if (composer) composer.classList.toggle('ai-on', aiMode);
    }
    input.placeholder = memoMode ? '想到哪写到哪，原话存进回忆录原版…'
      : (aiMode ? '问一句，联网检索后详答…' : '记一句，或问一句…');
  }
  if (memoToggleBtn) {
    memoToggleBtn.addEventListener('click', function () {
      memoMode = !memoMode;
      if (memoMode) aiMode = false;   // 互斥：进回忆就退出详答
      try {
        localStorage.setItem(MEMO_MODE_STORE, memoMode ? '1' : '0');
        localStorage.setItem(AI_MODE_STORE, aiMode ? '1' : '0');
      } catch (e) {}
      renderMemoToggle();
      // 2026-11-23 Owner：切模式不自动弹键盘（和 AI 详答一致）。想输入时用户自会点输入框。
    });
  }
  if (aiToggleBtn) {
    aiToggleBtn.addEventListener('click', function () {
      aiMode = !aiMode;
      if (aiMode) memoMode = false;   // 互斥：进详答就退出回忆
      try {
        localStorage.setItem(AI_MODE_STORE, aiMode ? '1' : '0');
        localStorage.setItem(MEMO_MODE_STORE, memoMode ? '1' : '0');
      } catch (e) {}
      renderAiToggle();
      renderMemoToggle();
    });
  }
  renderAiToggle();
  renderMemoToggle();

  // ---------- 底部面板（AI 模式 / ＋ 共用一套开合） ----------
  // sheetScrim / openSheet 已在顶部 DOM 引用区初始化，此处只定义开合逻辑。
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

  renderModeChip();

  // ---------- 「＋」面板：只留两个真正低频的动作 ----------
  function openPlusSheet() {
    var body = $('plusSheetBody');
    body.textContent = '';
    body.appendChild(sheetRow('增补文件', '选文件即入库，原文一字不改', function () {
      $('fileInput').click();
    }));
    body.appendChild(sheetRow('一页小抄', '改一条核心事实，回答立刻跟着变', function () {
      openFactsModal();
    }));
    body.appendChild(sheetRow('回忆录原版', '你口述过的每一段，逐字累积的源头文件', function () {
      openMemoModal();
    }));
    showSheet($('plusSheet'));
  }
  $('btnPlus').addEventListener('click', openPlusSheet);
  var dailyRunBtn = $('dailyRun');
  if (dailyRunBtn) dailyRunBtn.addEventListener('click', runDailyOnce);

  // ---------- 消息渲染 ----------
  function hideEmpty() {
    if (empty && empty.parentNode) empty.parentNode.removeChild(empty);
    empty = null;
    // 空态结束，恢复对话区滚动（历史消息需要上下翻）
    if (chat) chat.classList.remove('empty-state');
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
  var INTENT_RETRY = { query: '查询', record: '记录', ask: '问答', task: '任务' };
  var RECORD_RETRY = { past: '往事', now: '当下', idea: '妙想', todo: '待办' };
  // 北京时间 HH:MM：回执显示的是存下来的时刻，不是浏览器时区。
  function bjHM(iso) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return '';
    var d = new Date(t + 8 * 3600 * 1000);
    var h = d.getUTCHours(), m = d.getUTCMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  // 只做显示：把后端 intent 映射成三色模块标签（查询 / 记录·子类 / 问答）
  function undInfo(info) {
    var it = info.intent || '';
    if (it === 'record' || it === 'remind' || info.recordKind) {
      var sub = info.recordKind ? (RECORD_RETRY[info.recordKind] || '') : '';
      return { cls: 'record', label: '记录' + (sub ? ' · ' + sub : '') };
    }
    if (it === 'query') return { cls: 'query', label: '查询' };
    if (it === 'task') return { cls: 'kind-task', label: '任务' };
    if (it === 'ask') return { cls: 'ask', label: '问答' };
    if (it === 'correct') return { cls: 'kind-task', label: '更正' };
    var u = String(info.understanding || '');
    if (/查|档案|检索|出处|哪年|什么时候|多少|谁|名字/.test(u) && !/记/.test(u)) return { cls: 'query', label: '查询' };
    return { cls: 'ask', label: '问答' };
  }
  function addAi(text, sources, meta, noSave, info) {
    hideEmpty();
    var row = el('div', 'msg ai');
    var b = el('div', 'bubble');
    var savedEl = null;
    var answerBody = null;
    var moreBtn = null;
    info = info || {};
    var revoked = !!info.revoked;
    if (revoked) text = '已撤销，这条不再进档案。';

    // 二次操作收进一个菜单：主视线只留答案、一行出处、一行「时间 · 分类」和一个 ⋯。
    // 点分类标签或 ⋯ 展开同一个菜单：改判 / 撤销 / 复制 / 查看原文 / 模型信息。
    var uinfo = undInfo(info);
    var lastQ = info.question || '';
    var tag = null, menuBox = null, menuToggle = null;
    if (revoked) {
      // 撤销过就是撤销过：刷新后也不能变回「记录 · 当下」（2026-11-19 用户实测）。
      tag = el('span', 'und-tag kind-chip gone', '已撤销');
    } else if (info.understanding || info.intent || info.recordKind) {
      tag = el('span', 'und-tag kind-chip ' + uinfo.cls, uinfo.label);
      tag.title = '点这里：改判、撤销、复制';
      menuBox = el('div', 'und menu');
      menuBox.hidden = true;
      function setTag(label, cls) { tag.textContent = label; tag.className = 'und-tag kind-chip ' + cls; }
      function menuOpt(label, cls, fn) {
        var s = el('span', 'und-tag kind-chip ' + (cls || ''), label);
        s.addEventListener('click', function (ev) { ev.stopPropagation(); fn(); });
        menuBox.appendChild(s);
        return s;
      }
      function menuNote(t) { if (t) menuBox.appendChild(el('div', 'menu-note', t)); }
      function menuClose() { menuBox.hidden = true; menuBox.textContent = ''; }
      function copyAnswer() {
        var raw = text || '';
        var done = function () { menuClose(); setConn('已复制'); };
        var fb = function () {
          var ta = document.createElement('textarea');
          ta.value = raw; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); } catch (e) {}
          ta.remove(); done();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(raw).then(done).catch(fb);
        } else fb();
      }
      function undReclassify(k) {
        function ok(r) {
          if (!r || !r.ok) { setConn((r && r.message) || '改判失败，稍后再试'); return; }
          if (r.need === 'date') { setConn(r.ask || '这条待办还缺日期'); return; }
          info.recordKind = r.record_kind;
          setTag('记录 · ' + (RECORD_RETRY[r.record_kind] || RECORD_RETRY[k] || ''), 'record');
          menuClose();
          setConn(r.message || '已重新处理');
          tLoad(true);
        }
        if (info.inboxId) {
          kit('records/reclassify', { method: 'POST', body: JSON.stringify({ inbox_id: info.inboxId, record_kind: k }) })
            .then(ok).catch(function () { setConn('改判失败，稍后再试'); });
        } else {
          if (!lastQ) { setConn('这句太久了，重新问一次就能改判。'); return; }
          kit('records/commit', { method: 'POST', body: JSON.stringify({ text: lastQ, record_kind: k }) })
            .then(ok).catch(function () { setConn('改判失败，稍后再试'); });
        }
      }
      function recordOpts(extra) {
        Object.keys(RECORD_RETRY).forEach(function (k) {
          menuOpt(RECORD_RETRY[k], 'record', function () { undReclassify(k); });
        });
        if (extra) extra();
      }
      // 撤销要落到本机历史里，不然刷新后这条又变回「记录 · 当下」。
      function revokeHistory() {
        for (var i = chatHistory.length - 1; i >= 0; i--) {
          var m = chatHistory[i];
          if (!m || m.r !== 'a' || m.rev) continue;
          var hit = info.inboxId ? (m.inbox === info.inboxId) : (lastQ && m.uq === lastQ);
          if (hit) { m.rev = 1; m.inbox = ''; m.saved = ''; m.doc = ''; m.it = ''; m.rk = ''; break; }
        }
        saveChat();
      }
      // 撤销：说得不对、记错了类型又不想留痕，就当场收回。
      // 服务端只回滚这条派生出来的东西（文档软删），不物理删任何原文。
      function undUndo() {
        if (!lastQ && !info.inboxId) { setConn('这句太久了，重新说一句就能撤。'); return; }
        var body = { text: lastQ };
        if (info.inboxId) body.inbox_id = info.inboxId;
        post('records/undo', body).then(function (r) {
          if (!r || !r.ok) { setConn((r && r.message) || '撤销失败，稍后再试'); return; }
          revokeHistory();
          rvDrop(info.docId);
          info.inboxId = '';
          setTag('已撤销', 'gone');
          menuClose();
          if (savedEl) { savedEl.textContent = ''; savedEl.hidden = true; }
          if (moreBtn) moreBtn.hidden = true;
          if (answerBody) answerBody.textContent = '已撤销，这条不再进档案。';
          setConn(r.message || '已撤销');
          tLoad(true);
        }).catch(function () { setConn('撤销失败，稍后再试'); });
      }
      function menuBuild() {
        menuBox.textContent = '';
        if (uinfo.cls === 'record') {
          recordOpts(null);
        } else {
          var cur = uinfo.cls === 'kind-task' ? 'task' : uinfo.cls;
          ['query', 'record', 'ask', 'task'].forEach(function (v) {
            if (v === cur) return;
            menuOpt(INTENT_RETRY[v], v === 'task' ? 'kind-task' : v, function () {
              if (v === 'record') {
                menuBox.textContent = '';
                recordOpts(function () { menuOpt('返回', '', menuBuild); });
                return;
              }
              if (!lastQ) { setConn('这句太久了，重新问一次就能改判。'); return; }
              menuClose();
              handleSend(lastQ, { forceIntent: v });
            });
          });
        }
        menuOpt('复制', '', copyAnswer);
        if (info.docId) menuOpt('查看原文', '', function () { menuClose(); openDoc(info.docId); });
        menuOpt('撤销这条', 'warn', undUndo);
        if (isAi) {
          var webN = Number(info.web && info.web.n || 0);
          menuNote(webN > 0 ? '联网 · ' + webN + ' 条来源' : '通用回答 · 未查档案');
        }
        menuNote(meta || '');
      }
      // 用赋值而不是块内函数声明：严格模式下块内 function 不外泄，
      // 底栏的 ⋯ 会拿到 undefined（2026-11-19 真机报 menuToggle is not defined）。
      menuToggle = function () {
        if (!menuBox.hidden) { menuClose(); return; }
        menuBuild();
        menuBox.hidden = false;
      };
      tag.addEventListener('click', menuToggle);
    }

    var isAi = String(info.mode || '') === 'ai';
    var body = el('div');
    var rawText = String(text || '');
    if (isAi) {
      // AI 详答：长文用 Markdown 渲染，不折叠（小标题/清单是答案的主体）。
      renderMd(rawText, body);
      body.className = 'md';
    } else {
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
    }
    // 1-1 极致极清回执（2026-11-21）：把「我把它理解成什么」用一行人话写在答案上方。
    // 以前只有底栏一个色块标签，understanding 文本存了却从不显示；详答态连标签口径都模糊。
    // 现在普通态/详答态都给一条明确回执，判错了点标签即可改判（菜单逻辑不变）。
    if (info.understanding && !revoked) {
      var recv = el('div', 'recv-line');
      recv.appendChild(el('b', '', '我理解成'));
      recv.appendChild(el('span', '', String(info.understanding)));
      b.appendChild(recv);
    }
    b.appendChild(body);

    // 出处只留一行；其余收进“更多出处”，不把回答下面堆成三行。
    if (info.cites && info.cites.length) {
      var citeLine = function (c) {
        var line = el('div', 'cite', '出处：' + (c.title || '未命名资料') +
          (c.where ? ' · ' + c.where : ''));
        if (c.url) {
          line.addEventListener('click', function () {
            window.open(c.url, '_blank', 'noopener,noreferrer');
          });
        } else if (c.doc_id) { line.addEventListener('click', function () { openDoc(c.doc_id, c.title); }); }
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
    // 不联网就说清楚：最新情况不能靠模型记忆硬答。
    if (info.note) b.appendChild(el('div', 'answer-note', info.note));
    // 任务方案：默认折起来，想看再点开，别把对话流撑爆。
    if (info.plan) {
      var det = document.createElement('details');
      var sum = el('summary', 'cite', '查看任务方案（' + (info.task_id ? '#' + info.task_id : '') + '）');
      var pre = el('div', 'cc-quote', info.plan);
      det.appendChild(sum); det.appendChild(pre);
      b.appendChild(det);
    }
    answerBody = body;
    // 底栏只留：分类标签 · 已存时间 · ⋯。
    // 复制、模型名、耗时、更多出处都收进 ⋯ 菜单，别再拿工程信息占主视线。
    if (tag || info.savedAt) {
      var metaRow = el('div', 'meta');
      if (tag) metaRow.appendChild(tag);
      if (info.savedAt) {
        savedEl = el('span', 'saved-at', '已存 · ');
        savedEl.appendChild(el('b', '', bjHM(info.savedAt)));
        metaRow.appendChild(savedEl);
      }
      if (menuBox) {
        moreBtn = el('button', 'meta-more', '⋯');
        moreBtn.type = 'button';
        moreBtn.title = '更多';
        moreBtn.onclick = menuToggle;
        metaRow.appendChild(moreBtn);
        b.appendChild(menuBox);
      }
      b.appendChild(metaRow);
    } else if (menuBox) {
      b.appendChild(menuBox);
    }
    row.appendChild(b);
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
    if (!noSave) remember({ r: 'a', t: String(text || ''), meta: meta || '',
      und: info.understanding || '', uq: info.question || '',
      intent: info.intent || '', recordKind: info.recordKind || '',
      inbox: info.inboxId || '', saved: info.savedAt || '', doc: info.docId || '',
      cites: (info.cites || []).slice(0, 3) });
  }

  function addNote(text) {
    hideEmpty();
    var row = el('div', 'msg ai');
    var b = el('div', 'bubble');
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
  function syncSend() { sendBtn.disabled = busy || !(input.value || '').trim(); }
  function setBusy(on) {
    busy = !!on;
    syncSend();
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

    // 回忆模式独立通道（2026-11-22）：不进对话、不动模型，逐字追加进云端原版回忆录。
    // 回执只报"第 N 段 · 共 X 字"，让用户知道每段话去了哪、累积成了什么。
    if (memoMode) {
      input.value = '';
      if (!(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'))) input.style.height = 'auto';
      syncSend();
      addUser(text);
      setBusy(true);
      kit('memoir/say', { method: 'POST', body: JSON.stringify({ text: text }) }).then(function (d) {
        setBusy(false);
        if (d && d.ok) {
          addNote('已存入原版回忆录 · 第 ' + d.seg_n + ' 段 · 本篇 ' + d.chars + ' 字 · 累计 ' + d.total_chars + ' 字');
          try { localStorage.setItem('lifeos_memoir_stats', JSON.stringify({ segs: d.seg_n, chars: d.total_chars })); } catch (e) {}
        } else {
          addNote('没存上：' + ((d && (d.error || d.code)) || '未知错误') + '——再点一次发送即可重试。');
        }
      }).catch(function () {
        setBusy(false);
        addNote('没存上（网络），这段话还在输入框里，可以再发。');
        try { input.value = text; } catch (e) {}
      });
      return;
    }

    // 带最近对话给服务端：只用于理解指代和延续语气，不当档案证据。
    // 普通模式 8 轮 × 1200 字（原样）；AI 详答 12 轮 × 4000 字（后端已放宽）。
    var histTurns = aiMode ? 12 : 8, histChars = aiMode ? 4000 : 1200;
    var historyForModel = chatHistory.slice(-histTurns).map(function (m) {
      return { role: m.r === 'u' ? 'user' : 'assistant', content: String(m.t || '').slice(0, histChars) };
    }).filter(function (m) { return !!m.content; });
    if (historyForModel.length && historyForModel[historyForModel.length - 1].role === 'user' &&
        historyForModel[historyForModel.length - 1].content === text) historyForModel.pop();

    if (typeof textOverride !== 'string') {
      input.value = '';
      if (!(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'))) input.style.height = 'auto';
      syncSend();
      addUser(text);
      pendingOp = 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    var op = pendingOp;
    setBusy(true);
    showTyping();

    streamOrApi('/m/api/ai-chat/stream', {
      method: 'POST',
      body: JSON.stringify({
        content: text, model_preference: modelPref || 'auto', mask: maskPref || 'default',
        history: historyForModel,
        session_id: sessionId, operation_id: op,
        force_intent: aiMode ? '' : (opts.forceIntent || ''),
        mode: aiMode ? 'ai' : 'normal'
      })
    }).then(function (d) {
      setBusy(false);
      hideTyping();
      if (d.type === 'record') {
        addAi(d.msg || '已记下。', [], '', false, {
          understanding: d.understanding, question: text,
          intent: d.intent || 'record',
          recordKind: d.record_kind, inboxId: d.inbox_id,
          savedAt: (d.stored && d.stored.at) || '',
          docId: (d.stored && d.stored.doc_id) || d.doc_id || ''
        });
        tLoad(true);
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
        intent: d.intent,
        mode: d.mode || (aiMode ? 'ai' : ''),
        web: d.web || null,
        note: d.note || '',
        recordKind: d.record_kind,
        inboxId: (d.stored && d.stored.inbox_id) || d.inbox_id,
        savedAt: (d.stored && d.stored.at) || '',
        docId: (d.stored && d.stored.doc_id) || '',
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
    if (!(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'))) {
      this.style.height = 'auto';
      this.style.height = Math.min(this.scrollHeight, 120) + 'px';
    }
    syncSend();
  });
  syncSend();

  // ---------- 任务抽屉 ----------
  // ---------- 知识层：统一走 /m/api/kit/* ----------
  function kit(path, opts) { return api('/m/api/kit/' + path, opts); }
  // 顶部今日一句条已移除，不再发那个请求；记录回报改由今天页与聊天回复承担。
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

  // ---------- 任务对话弹窗已删除（2026-11-14）：要电脑做的活儿直接在对话里说，
  // 命中交付物硬信号才建任务；任务只在设置「电脑任务」一处看。----------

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
    if (kind === 'junk_recycle') return '拦下的碎片，留不留你说了算';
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
    var skip = el('button', 'cc-skip', c.kind === 'junk_recycle' ? '不留' : '跳过'); skip.type = 'button';
    skip.onclick = function () { decideCard(c.id, 'reject'); };
    head.appendChild(skip);
    box.appendChild(head);

    var q = el('div', 'cc-quote');
    renderQuote(q, c.original_text, c.ai_claim);
    box.appendChild(q);

    var src = fileName(c.doc_path);
    box.appendChild(el('div', 'cc-src', src ? '原文 · ' + src + ' · 上下滑动看前后几行' : '原文'));

    var btns = el('div', 'cc-btns');
    var go = el('button', 'go', c.kind === 'junk_recycle' ? '留着（退回待确认）' : '记下这句'); go.type = 'button';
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
    if (taskTab === 'center') { renderCenter(); return; }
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

  // ---------- P1-5 确认中心：三表统一视图（提案/事件草稿/纠错卡一屏分级） ----------
  var centerData = null, centerLoading = false, lastCenterBatch = null;
  function centerFetch(force) {
    if (centerData && !force) return Promise.resolve(centerData);
    if (centerLoading) return Promise.resolve(null);
    centerLoading = true;
    return kit('confirmations/list?limit=30').then(function (d) {
      centerData = d || null; centerLoading = false; return centerData;
    }).catch(function (e) { centerLoading = false; return null; });
  }
  function renderCenter() {
    taskList.appendChild(el('p', 'quiet', '确认中心加载中…'));
    centerFetch(false).then(function (d) {
      if (taskTab !== 'center') return;
      taskList.textContent = '';
      if (!d || !d.ok) { taskList.appendChild(el('p', 'quiet', '读取失败，稍后再试。')); return; }
      var c = d.counts || {};
      taskList.appendChild(el('p', 'cc-note',
        '共 ' + d.total_pending + ' 条 · 高危 ' + (c.high || 0) + ' · 一般 ' + (c.mid || 0) + ' · 可批量 ' + (c.low_risk || 0)));
      // 低风险批量采纳条：只在有待采纳时出现；确认后执行，整批可撤销
      if (c.low_risk > 0) {
        var bar = el('div', 'cc-batchbar');
        bar.appendChild(el('span', '', '有 ' + c.low_risk + ' 条低风险候选（审计建议采纳+双来源+非高危）'));
        var ab = el('button', 'mini-btn on', '批量采纳'); ab.type = 'button';
        ab.onclick = function () {
          if (!window.confirm('一次采纳最多 20 条低风险候选，整批可撤销。确认执行？')) return;
          ab.disabled = true; ab.textContent = '处理中…';
          post('confirmations/adopt-low-risk', {}).then(function (r) {
            if (r && r.batch_id) lastCenterBatch = r.batch_id;
            setConn('已批量采纳 ' + ((r && r.done) || 0) + ' 条（可撤销）');
            centerData = null; renderCenter();
          }).catch(function () { setConn('批量采纳失败'); ab.disabled = false; ab.textContent = '批量采纳'; });
        };
        bar.appendChild(ab);
        if (lastCenterBatch) {
          var ub = el('button', 'mini-btn', '撤销上一批'); ub.type = 'button';
          ub.onclick = function () {
            if (!window.confirm('撤销批次 ' + lastCenterBatch + '：小抄条目退回候选，可重查。')) return;
            post('confirmations/undo-batch', { batch_id: lastCenterBatch }).then(function (r) {
              setConn('已撤销 ' + ((r && r.undone) || 0) + ' 条');
              lastCenterBatch = null; centerData = null; renderCenter();
            }).catch(function () { setConn('撤销失败'); });
          };
          bar.appendChild(ub);
        }
        taskList.appendChild(bar);
      }
      (d.items || []).forEach(function (it) { taskList.appendChild(centerCard(it)); });
      if (!d.items || !d.items.length) taskList.appendChild(el('p', 'quiet', '没有待确认的，干净了。'));
      taskList.appendChild(el('p', 'cc-note', '高危（健康/财务/身份）必须逐条确认；低风险批量采纳整批可撤销。你的原话一个字都不改。'));
    });
  }
  function centerCard(it) {
    var box = el('div', 'cc-item');
    var head = el('div', 'cc-item-h');
    var impTxt = { high: '高危', mid: '一般', low: '低风险' };
    var badge = el('span', 'cc-imp ' + (it.low_risk ? 'low' : it.impact_level),
      impTxt[it.low_risk ? 'low' : it.impact_level] || it.impact_level);
    head.appendChild(badge);
    head.appendChild(document.createTextNode(String(it.subject || '候选')));
    box.appendChild(head);
    box.appendChild(el('div', 'cc-item-c', String(it.candidate || '').slice(0, 140)));
    var metaBits = [];
    var typeCn = { fact: '事实候选', event: '事件草稿', correction: '纠错卡', person: '人物候选' };
    metaBits.push(typeCn[it.item_type] || it.item_type);
    if (it.evidence_count) metaBits.push('对照 ' + it.evidence_count + ' 个来源');
    if (it.source_refs && it.source_refs.length) metaBits.push('来自 ' + it.source_refs.slice(0, 2).join('、'));
    box.appendChild(el('div', 'cc-item-s', metaBits.join(' · ')));
    var acts = el('div', 'cc-item-a');
    var okLbl = it.item_type === 'event' ? '确认' : (it.item_type === 'person' ? '是这个人' : '采纳');
    var ok = el('button', 'mini-btn on', okLbl); ok.type = 'button';
    ok.onclick = function () { centerDecide(it.item_id, 'accept', box); };
    var noLbl = it.item_type === 'event' ? '不是这事' : (it.item_type === 'person' ? '查无此人' : '不用');
    var no = el('button', 'mini-btn', noLbl); no.type = 'button';
    no.onclick = function () { centerDecide(it.item_id, 'reject', box); };
    acts.appendChild(ok); acts.appendChild(no);
    if (it.item_type === 'event') {
      var dsp = el('button', 'mini-btn', '搁置'); dsp.type = 'button';
      dsp.onclick = function () { centerDecide(it.item_id, 'dismiss', box); };
      acts.appendChild(dsp);
    }
    box.appendChild(acts);
    return box;
  }
  function centerDecide(itemId, action, box) {
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = true; });
    post('confirmations/decide', { item_id: itemId, action: action }).then(function (r) {
      if (box && box.parentNode) box.parentNode.removeChild(box);
      if (centerData) {
        centerData.items = (centerData.items || []).filter(function (x) { return x.item_id !== itemId; });
        centerData.total_pending = Math.max(0, (centerData.total_pending || 1) - 1);
      }
      if (action === 'accept') setConn('已确认进档案');
    }).catch(function (e) {
      setConn('操作失败：' + ((e && e.message) || '稍后再试'));
      Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = false; });
    });
  }

  var lastTaskFetch = 0;

  function setTaskTab(tab) {
    taskTab = tab;
    [['tabConfirm', 'confirm'], ['tabCenter', 'center'], ['tabOpen', 'open'], ['tabDone', 'done']].forEach(function (x) {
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
  $('tabCenter').addEventListener('click', function () { setTaskTab('center'); });

  // ---------- 档案库：目录树 + 一字不改的原文 ----------
  var archiveData = null, expanded = {};

  function renderArchiveStats(d) {
    $('archiveStats').textContent = d.total_docs + ' 篇 · ' + num(d.total_chars) +
      ' · ' + (d.categories || []).length + ' 类 · 待确认 ' + d.pending_cards +
      ' 条 · 小抄 ' + d.pinned_facts + ' 条 · 索引 ' + (d.indexed_facts || 0) + ' 条';
  }
  // ---------- 回忆录查漏补缺：阶段×维度覆盖矩阵 + 空白格引导输入 ----------
  // 后端 recall-gaps.js 把「哪段人生×哪个主题没记录」算成矩阵，空白/稀薄格
  // 自动生成 lifeos_gap(kind='recall')；这里渲染矩阵并直接回答（复用 gaps/answer）。
  var recallLoaded = false;
  function loadRecall(force) {
    if (recallLoaded && !force) return;
    var stats = $('recallStats'), grid = $('recallGrid'), gaps = $('recallGaps');
    if (!stats || !grid) return;
    stats.textContent = '正在对照你的原文、事件、微信和账单…';
    kit('recall/matrix').then(function (d) {
      if (!d || !d.ok || !d.cells) { stats.textContent = '覆盖矩阵读取失败，稍后再试'; return; }
      recallLoaded = true;
      var LV = { blank: { c: '#e5484d', t: '空白' }, thin: { c: '#f5a623', t: '很少' }, ok: { c: '#46a758', t: '有记录' }, rich: { c: '#2f9e6e', t: '较全' } };
      // 统计
      var blanks = d.cells.filter(function (c) { return c.cover.level === 'blank'; }).length;
      var thins = d.cells.filter(function (c) { return c.cover.level === 'thin'; }).length;
      stats.textContent = d.cells.length + ' 个格子里：空白 ' + blanks + ' · 很少 ' + thins + ' · 今天新问 ' + (d.inserted || 0) + ' 条';
      // 矩阵：行=阶段，列=维度（8×8 太挤，列头只放图标字）
      var dims = [];
      for (var i = 0; i < d.cells.length; i++) { if (dims.indexOf(d.cells[i].dim_cn) < 0) dims.push(d.cells[i].dim_cn); }
      var stages = [];
      for (var j = 0; j < d.cells.length; j++) { if (stages.indexOf(d.cells[j].stage) < 0) stages.push(d.cells[j].stage); }
      var tbl = el('div', 'recall-tbl');
      var head = el('div', 'recall-tr');
      head.appendChild(el('span', 'recall-th', ''));
      dims.forEach(function (n) { head.appendChild(el('span', 'recall-th', n.slice(0, 2))); });
      tbl.appendChild(head);
      stages.forEach(function (sn) {
        var tr = el('div', 'recall-tr');
        tr.appendChild(el('span', 'recall-th', sn));
        dims.forEach(function (dn) {
          var cell = null;
          for (var k = 0; k < d.cells.length; k++) { if (d.cells[k].stage === sn && d.cells[k].dim_cn === dn) { cell = d.cells[k]; break; } }
          var td = el('span', 'recall-td');
          var lv = LV[(cell && cell.cover.level) || 'blank'];
          td.style.background = lv.c;
          td.title = sn + ' × ' + dn + '：' + lv.t + (cell ? ('（主题事件' + cell.dim_events + '/阶段' + cell.stage_events + ' 原文邻近命中' + cell.memoir_near + '）') : '');
          tr.appendChild(td);
        });
        tbl.appendChild(tr);
      });
      grid.textContent = '';
      grid.appendChild(tbl);
      grid.appendChild(el('p', 'subtle', '绿=有记录 黄=很少 红=空白（悬停/长按格子看构成）。微信/账单的事发时间已按原文明示日期回填（2013 年起），作为旁证显示在格子里；打分仍只看主题事件与回忆录原文，旁证不染绿。补一句口述最能点亮空白格。'));
      // 待回答的查漏问题
      if (gaps) {
        gaps.textContent = '';
        var pend = (d.pending || []).slice(0, 8);
        if (!pend.length) gaps.appendChild(el('p', 'quiet', '查漏问题都回答完了——空白格会在你补原文或新数据进来后自动重算。'));
        pend.forEach(function (g) {
          var box = el('div', 'recall-gap');
          box.appendChild(el('div', 'gap-q', String(g.question || '')));
          var inp = el('input', 'gap-a');
          inp.type = 'text';
          inp.placeholder = '想起来多少写多少，一句话也算…';
          var send = el('button', 'mini-btn on', '记下'); send.type = 'button';
          function answer() {
            var v = String(inp.value || '').trim();
            if (!v) { setConn('先写一句再记。'); return; }
            send.disabled = true;
            post('gaps/answer', { id: g.id, text: v }).then(function (r) {
              if (r && r.ok) { recallLoaded = false; if (box.parentNode) box.parentNode.removeChild(box); setConn(r.message || '已记入档案'); }
              else { send.disabled = false; setConn((r && r.message) || '这条没记上'); }
            }).catch(function () { send.disabled = false; setConn('这条没记上，稍后再试'); });
          }
          send.onclick = answer;
          inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); answer(); } });
          var skip = el('button', 'mini-btn', '这段不想补'); skip.type = 'button';
          skip.onclick = function () {
            post('gaps/dismiss', { id: g.id }).then(function () { if (box.parentNode) box.parentNode.removeChild(box); }).catch(function () { setConn('没跳过，稍后再试'); });
          };
          var acts = el('div', 'gap-actions');
          acts.appendChild(send); acts.appendChild(skip);
          box.appendChild(inp); box.appendChild(acts);
          gaps.appendChild(box);
        });
      }
    }).catch(function (e) { stats.textContent = '读取失败：' + ((e && e.message) || ''); });
  }

  // 历程曲线（2026-11-22）：账单年月收支 + 微信年月互动量，均为确定性聚合。
  var curveLoaded = false;
  function loadCurve(force) {
    if (curveLoaded && !force) return;
    var money = $('moneyCurve'), rel = $('relationCurve');
    if (!money || !rel) return;
    money.textContent = '正在汇总逐笔账单…'; rel.textContent = '正在汇总微信条目…';
    function sparkline(rows, key, color) {
      var box = el('div', 'curve-spark');
      if (!rows.length) { box.appendChild(el('span', 'quiet', '暂无数据')); return box; }
      var max = 0;
      rows.forEach(function (m) { if (m[key] > max) max = m[key]; });
      rows.forEach(function (m) {
        var bar = el('span', 'curve-bar');
        bar.style.height = Math.max(3, Math.round((m[key] / (max || 1)) * 46)) + 'px';
        bar.style.background = color;
        bar.title = m.ym + '：' + m[key] + '（点看当月明细）';
        bar.style.cursor = 'pointer';
        bar.setAttribute('role', 'button');
        // P3 下钻：点柱子看该月账单/微信 top3 + 事件
        bar.onclick = function () { drillMonth(m.ym); };
        box.appendChild(bar);
      });
      return box;
    }
    kit('timeline/money').then(function (d) {
      if (!d || !d.ok) { money.textContent = '账单汇总失败'; return; }
      curveLoaded = true;
      money.textContent = '';
      var r = d.recent12 || {};
      money.appendChild(el('div', 'curve-head', '钱与工作 · 近12个月（' + (r.from || '—') + ' 至 ' + (r.to || '—') + '）'));
      money.appendChild(el('div', 'subtle', '收入 ¥' + (r.income || 0).toLocaleString() + ' · 支出 ¥' + (r.expense || 0).toLocaleString() + ' · 净 ¥' + (r.net || 0).toLocaleString() + (r.peakExpense ? ' · 支出峰值 ' + r.peakExpense.ym + ' ¥' + r.peakExpense.amount.toLocaleString() : '')));
      money.appendChild(sparkline((d.months || []).slice(-24), 'expense', '#e5484d'));
      money.appendChild(el('p', 'subtle', '红柱=每月支出（近24个月）。来源：' + (d.docs || 0) + ' 份逐笔账单，重复行已剔除。'));
    }).catch(function () { money.textContent = '账单汇总失败，稍后再试'; });
    kit('timeline/relation').then(function (d) {
      if (!d || !d.ok) { rel.textContent = '微信汇总失败'; return; }
      rel.textContent = '';
      var r = d.recent12 || {};
      rel.appendChild(el('div', 'curve-head', '关系亲疏 · 近12个月（' + (r.from || '—') + ' 至 ' + (r.to || '—') + '）'));
      rel.appendChild(el('div', 'subtle', '月均 ' + (r.avg || 0) + ' 条互动记录，共 ' + (r.msgs || 0) + ' 条。'));
      rel.appendChild(sparkline((d.months || []).slice(-24), 'msgs', '#5b7fc7'));
      rel.appendChild(el('p', 'subtle', '蓝柱=每月消息条数（近24个月）。这是互动量代理指标，不等于感情亲疏；' + (d.docs || 0) + ' 份微信条目参与聚合。'));
    }).catch(function () { rel.textContent = '微信汇总失败，稍后再试'; });
  }
  // P3 下钻：点某月柱子 → timeline/month 返回该月账单/微信 top3 + 事件，就地展开。
  function drillMonth(ym) {
    var box = $('curveDrill');
    if (!box) return;
    box.hidden = false;
    box.textContent = '正在展开 ' + ym + ' …';
    kit('timeline/month?ym=' + encodeURIComponent(ym)).then(function (d) {
      box.textContent = '';
      box.appendChild(el('div', 'curve-head', ym + ' 当月明细'));
      if (d && d.bills) {
        var cats = (d.bills.topCat || []).map(function (c) { return c.key + ' ¥' + Number(c.n).toLocaleString(); }).join('、');
        box.appendChild(el('div', 'subtle', '账单：支出 ¥' + Number(d.bills.expense).toLocaleString() + ' · 收入 ¥' + Number(d.bills.income).toLocaleString() + ' · ' + d.bills.rows + ' 笔' + (cats ? '（' + cats + '）' : '')));
      } else box.appendChild(el('div', 'subtle', '账单：当月无逐笔记录'));
      if (d && d.wechat) {
        var dims = (d.wechat.topDim || []).map(function (c) { return c.key + ' ' + c.n; }).join('、');
        box.appendChild(el('div', 'subtle', '微信：' + d.wechat.msgs + ' 条（互动量代理指标）' + (dims ? ' · 话题 ' + dims : '')));
      } else box.appendChild(el('div', 'subtle', '微信：当月无条目'));
      var evs = (d && d.events) || [];
      if (evs.length) {
        box.appendChild(el('div', 'subtle', '当月事件 ' + evs.length + ' 条：'));
        evs.slice(0, 5).forEach(function (e) {
          box.appendChild(el('div', 'fact-meta', '· ' + (e.date || '') + ' ' + String(e.title).slice(0, 40)));
        });
      } else box.appendChild(el('div', 'subtle', '当月无事件档案'));
      if (d && d.note) box.appendChild(el('div', 'subtle', d.note));
    }).catch(function () { box.textContent = '下钻失败，稍后再试'; });
  }
  // P4 多维联动：候选关系列表 + 生成按钮 + 健康×生活对照（全部只读呈现，确认走既有卡片流）
  var KIND_CN = { event: '事件', wechat: '微信', bill: '账单' };
  function loadCrossLink() {
    var box = $('crossRel'), hbox = $('crossHealth'), btn = $('crossBuildBtn');
    if (!box) return;
    if (btn) btn.onclick = function () {
      btn.disabled = true; btn.textContent = '正在配对…';
      post('relations/build', {}).then(function (d) {
        btn.disabled = false; btn.textContent = '生成候选关系';
        setConn('新增候选关系 ' + ((d && d.candidates) || 0) + ' 条（±7 天邻近匹配，全部待你确认）');
        loadCrossLink();
      }).catch(function () { btn.disabled = false; btn.textContent = '生成候选关系'; setConn('配对失败，稍后再试'); });
    };
    kit('relations?status=pending').then(function (d) {
      box.textContent = '';
      var rs = (d && d.relations) || [];
      if (!rs.length) { box.appendChild(el('p', 'quiet', '还没有候选关系。点上方「生成候选关系」跑一轮多维邻近匹配。')); return; }
      box.appendChild(el('p', 'subtle', '候选 ' + rs.length + ' 条（人物 × 时间邻近的事）：'));
      rs.slice(0, 15).forEach(function (r) {
        var row = el('div', 'fact-row');
        row.appendChild(el('div', 'fact-value', r.person_name + ' ↔ ' + (KIND_CN[r.other_kind] || r.other_kind) + '「' + String(r.other_title || '').slice(0, 40) + '」'));
        row.appendChild(el('div', 'fact-meta', (r.occurred_at || '') + ' · 相差 ' + (r.gap_days || 0) + ' 天 · ' + ((r.evidence && r.evidence.source) || '')));
        box.appendChild(row);
      });
      if (rs.length > 15) box.appendChild(el('p', 'subtle', '……其余 ' + (rs.length - 15) + ' 条逐条确认'));
    }).catch(function () { box.textContent = '关系候选读不到（表可能还没建，先点生成）。'; });
    if (hbox) kit('cross/health-life').then(function (d) {
      hbox.textContent = '';
      if (!d || !d.ok || !(d.cross_lines || []).length) return;
      hbox.appendChild(el('div', 'curve-head', '健康 × 生活 对照（离线报告在线化）'));
      hbox.appendChild(el('div', 'subtle', d.note || ''));
      (d.cross_lines || []).slice(0, 8).forEach(function (l) {
        hbox.appendChild(el('div', 'fact-meta', String(l).slice(0, 120)));
      });
    }).catch(function () { /* 没有该报告就不显示 */ });
  }

  function loadArchive() {
    kit('stats').then(renderArchiveStats).catch(function () {});    kit('tree').then(function (d) {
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
                loadArchive();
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
              loadArchive();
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

  // ---------- 回忆录原版查看 / 导出 ----------
  var memoRaw = '';
  function openMemoModal() {
    $('memoModal').classList.add('on');
    $('memoModal').setAttribute('aria-hidden', 'false');
    $('memoDoc').textContent = '加载中…';
    kit('memoir/original').then(function (d) {
      if (!d || !d.ok) { $('memoDoc').textContent = '加载失败，稍后再试。'; return; }
      if (!d.exists) {
        $('memoDoc').textContent = '还没有内容。打开输入框上方的「回忆」开关，说第一段经历就会存到这里。';
        $('memoMeta').textContent = '这是你在「回忆模式」里说过的话的逐字原版。当前为空。';
        return;
      }
      memoRaw = d.content || '';
      // 头部说明块 + 每段 [口述·…·第N段] 标头单独着色渲染，正文逐字保留换行。
      var box = $('memoDoc');
      box.textContent = '';
      var intro = document.createElement('div');
      intro.style.cssText = 'color:var(--ink3);margin-bottom:8px';
      intro.textContent = '共 ' + d.segs + ' 段 · 正文 ' + d.chars + ' 字 · 更新于 ' + (d.updated_at || '');
      box.appendChild(intro);
      var parts = memoRaw.split(/\n\n(\[口述·[^\]]+\])\n/);
      // parts: [头部, 标头1, 正文1, 标头2, 正文2, ...]
      for (var i = 1; i < parts.length; i += 2) {
        var sh = el('span', 'seg', parts[i]);
        box.appendChild(sh);
        var bodyNode = document.createElement('span');
        bodyNode.textContent = parts[i + 1] || '';
        box.appendChild(bodyNode);
      }
      $('memoMeta').textContent = '这是你在「回忆模式」里说过的话的逐字原版。AI 只从这里衍生候选，不改这里一个字。';
    }).catch(function () { $('memoDoc').textContent = '加载失败，稍后再试。'; });
  }
  function closeMemoModal() {
    $('memoModal').classList.remove('on');
    $('memoModal').setAttribute('aria-hidden', 'true');
  }
  if ($('memoClose')) $('memoClose').addEventListener('click', closeMemoModal);
  if ($('memoModal')) $('memoModal').addEventListener('click', function (e) { if (e.target === this) closeMemoModal(); });
  if ($('memoExport')) $('memoExport').addEventListener('click', function () {
    if (!memoRaw) { setConn('原版还是空的，先说一段再导出'); return; }
    try {
      var blob = new Blob([memoRaw], { type: 'text/markdown;charset=utf-8' });
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'lifeos 口述回忆录.md';
      document.body.appendChild(link); link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); link.remove(); }, 500);
      setConn('已导出 lifeos 口述回忆录.md');
    } catch (e) { setConn('导出失败：' + (e && e.message || '浏览器不支持')); }
  });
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
      CHANGELOG_DATA = cl; // 会话内缓存：第二次打开不重拉
      if (cl && cl.days && cl.days[0] && cl.days[0].date) LOG_LATEST = cl.days[0].date;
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
    return LOG_LATEST || '';
  }
  function markLogSeen() {
    var dot = $('logDot');
    if (!dot) return;
    var seen = '';
    try { seen = localStorage.getItem(LOG_SEEN) || ''; } catch (e) {}
    // 最新日期来自 meta（随页面下发），红点判定不联网、不需要密钥。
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
    loadProposals();
  }

  // AI 攒的小抄候选：点「采纳」走后端 pinnedSet 正式入库，点「不用」只搁置。
  // 后台预检（免费额度跑的）只给"建议 + 理由"，不改 status、不自动入库——确认权只在人。
  function loadProposals() {
    kit('proposals').then(function (d) {
      var wrap = $('factProp'), box = $('propList');
      if (!wrap || !box) return;
      var ps = (d && d.proposals) || [];
      box.textContent = '';
      wrap.hidden = ps.length === 0;
      var head = $('propAuditNote');
      if (head) {
        var done = Number(d.audit_done || 0), total = Number(d.audit_total || 0);
        head.textContent = total && done
          ? ('待确认 ' + total + ' 条 · 已预检 ' + done + ' 条 · 这批先推 ' + ps.length + ' 条（建议采纳在前）')
          : (total ? ('共 ' + total + ' 条待你确认 · 这批先推 ' + ps.length + ' 条 · 后台正在逐条预检') : '');
      }
      ps.forEach(function (p) {
        var row = el('div', 'fact-row');
        // P1 分级标签：high=建议采纳 / mid=待预检 / low=存疑，帮用户先挑最有价值的看
        var tierCn = { high: '建议先看', mid: '待预检', low: '存疑' };
        if (p.tier) row.appendChild(el('div', 'fact-meta', '【' + (tierCn[p.tier] || p.tier) + '】'));
        var pick = el('label', 'subtle');
        pick.style.cssText = 'display:flex;align-items:center;gap:6px;margin:2px 0';
        var cb = document.createElement('input'); cb.type = 'checkbox'; cb.setAttribute('data-pid', String(p.id));
        pick.appendChild(cb); pick.appendChild(document.createTextNode('选中（用于批量不用）'));
        row.appendChild(pick);
        row.appendChild(el('div', 'fact-value', String(p.value).slice(0, 80)));
        row.appendChild(el('div', 'fact-keys', '问法：' + p.fact_key));
        var src = (p.evidence || []).map(function (e) { return e.category || e.title || ''; }).filter(Boolean).slice(0, 3).join(' ｜ ');
        row.appendChild(el('div', 'fact-meta', '对照 ' + (p.sources || 0) + ' 个来源' + (src ? '：' + src : '')));
        if (p.audit) {
          var vd = p.audit.verdict === 'adopt' ? '建议采纳' : p.audit.verdict === 'drop' ? '建议不要' : '存疑';
          var am = el('div', 'fact-meta');
          am.appendChild(el('span', 'audit-chip ' + p.audit.verdict, vd + ' ' + (p.audit.score || 0)));
          am.appendChild(el('span', '', p.audit.why ? (' · ' + p.audit.why) : ''));
          row.appendChild(am);
        }
        var acts = el('div', 'fact-actions');
        var yes = el('button', 'mini-btn on', '采纳'); yes.type = 'button';
        yes.onclick = function () { decideProposal(p.id, 'accept', row); };
        var no = el('button', 'mini-btn', '不用'); no.type = 'button';
        no.onclick = function () { decideProposal(p.id, 'reject', row); };
        acts.appendChild(yes); acts.appendChild(no);
        row.appendChild(acts);
        box.appendChild(row);
      });
    }).catch(function () { /* 候选读不到不影响小抄本体 */ });
  }
  function decideProposal(id, action, row) {
    post('proposals/decide', { id: id, action: action }).then(function () {
      if (row && row.parentNode) row.parentNode.removeChild(row);
      var box = $('propList');
      if (box && !box.children.length) { var w = $('factProp'); if (w) w.hidden = true; }
      if (action === 'accept') { loadFacts(); loadArchive(); setConn('已采纳进小抄'); }
    }).catch(function (e) { setConn('操作失败：' + ((e && e.message) || '稍后再试')); });
  }
  // P1 批量不用：只处理勾选的候选，显式调用、可回滚；批量采纳刻意不提供。
  var batchBtn = $('propBatchReject');
  if (batchBtn) batchBtn.addEventListener('click', function () {
    var box = $('propList');
    var ids = box ? Array.prototype.map.call(box.querySelectorAll('input[data-pid]:checked'), function (c) { return Number(c.getAttribute('data-pid')); }) : [];
    if (!ids.length) { setConn('先勾选要处理的候选'); return; }
    post('proposals/decide-batch', { ids: ids, action: 'reject' }).then(function (d) {
      setConn('已批量不用 ' + (d && d.done || ids.length) + ' 条（可回滚）');
      loadProposals(); loadArchive();
    }).catch(function (e) { setConn('批量操作失败：' + ((e && e.message) || '稍后再试')); });
  });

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
    quotaFold: function () { loadDaily(); },
    archiveFold: loadArchive,
    recallFold: function () { loadRecall(); },
    lifeCurveFold: function () { loadCurve(); },
    crossLinkFold: function () { loadCrossLink(); },
    bigFold: loadBigTasks, insightFold: loadInsights,
    timelineFold: loadTimeline, exportFold: loadExport,
    moduleFold: renderSwitches, uiFold: renderUiPanels
  };
  Array.prototype.forEach.call(document.querySelectorAll('#setDrawer .fold'), function (fold) {
    var head = fold.querySelector('.fold-h');
    if (!head) return;
    head.addEventListener('click', function () {
      // 「使用说明」和「一页小抄」不在抽屉里展开——内容长，直接弹独立窗口
      if (fold.id === 'guideFold') { openGuide(); return; }
      if (fold.id === 'factFold') { openFactsModal(); return; }
      var open = !fold.classList.contains('open');
      fold.classList.toggle('open', open);
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
      var loader = FOLD_LOADERS[fold.id];
      if (open && loader) loader();
    });
  });

  // 「任务队列」独立入口已删（2026-11-14）：任务只在设置「电脑任务」一处看。
  // 原来挂在这里的两个 btnTasks 监听指向已删除的顶栏按钮，一并去掉。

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
      var item = el('div', 'q-item');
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
      var sub = el('div', 'q-sub');
      item.appendChild(row);
      item.appendChild(sub);
      quotaList.appendChild(item);

      quotaRows[p.key] = { row: row, dot: dot, state: state, sub: sub };
    });
  }

  // ---------- 每日额度：今天榨了多少免费额度、跑了哪些任务 ----------
  function loadDaily() {
    if (!activeKey) return;
    api('/m/api/daily/status').then(function (d) {
      d = d || {};
      var sum = $('dailySummary');
      var totals = d.totals || {};
      if (sum) sum.textContent = d.ran_today
        ? ('自动批处理今天已运行 · 累计调用 ' + (totals.calls || 0) + ' 次、写派生 ' + (totals.rows || 0) + ' 条')
        : '等明早 06:00 自动跑，或点下面的按钮手动跑一轮。';
      // 主指标：今天用免费额度替代了多少次调用（真实全天汇总，不是最近 40 行）。
      var big = $('dqBig'), cap = $('dqCap'), note = $('dqHeroNote');
      var calls = totals.calls || 0;
      if (big) big.textContent = String(calls);
      if (cap) cap.textContent = '次免费模型调用（今天）';
      if (note) {
        if (!d.ran_today) note.textContent = '今天还没跑；跑起来后这里显示用免费额度做了多少事。';
        else if (totals.skipped_runs > 0 && !calls) note.textContent = '今天各任务检查过，但提纯层已榨完、暂无新活——这是好事，说明档案已整理干净；调用会在有新素材时自动发生。';
        else note.textContent = '省钱口径：这些调用走了免费/会员额度，未花 Qoder Credits；付费模型一次都没动。';
      }
      // 主区一：模型岗位牌——每行一个模型，三段信息：
      //   今天干了什么（lifeos_ai_usage 真实台账，按任务聚合）
      //   计划干什么（TASK_ROUTES 岗位表，首选/兜底分开）
      //   还剩多少（额度池状态或"客户端管理"）
      // Owner 2026-11-21 原话：「每个模型都干了些什么，准备干些什么，以及剩余的额度情况」。
      var duty = $('dailyDuty');
      if (duty) {
        duty.textContent = '';
        var taskCn = { chat:'问答/前台', ms_quota_drain:'夜间榨额度', classify:'意图分类', classify_vote:'分类复核票', narrative_extract:'叙事抽取(人物/事件)', extract:'事实抽取', extract_short:'短抽取', keywords:'关键词', qa:'档案问答', json:'结构化', polish:'润色', rewrite:'改写', rewrite_long:'长改写', digest:'短摘要', batch_rewrite:'批量改写', long_form:'长文', reasoning:'推理', probe:'探针', title:'标题', audit:'候选预检', light:'轻任务', deep:'重任务', ai_deep:'AI深任务', batch_summary:'批量摘要' };
        var act = d.model_activity || [];
        var order = d.model_order || [];
        var orderKeys = {}; order.forEach(function (m) { orderKeys[m.key] = m; });
        var merged = {}; var seq = [];
        act.forEach(function (a) { if (orderKeys[a.key] || String(a.key).indexOf(':') < 0) { merged[a.key] = Object.assign({ quota: orderKeys[a.key] || null }, a); } else { merged['x:' + a.key] = Object.assign({ quota: null }, a); } seq.push(0); });
        order.forEach(function (m) { if (!merged[m.key]) merged[m.key] = { key: m.key, display: m.display, calls: 0, ok: 0, tasks: [], planned_primary: (m.tasks_planned && m.tasks_planned.primary) || [], planned_backup: [], quota: m }; });
        var rowsA = Object.keys(merged).map(function (k) { return merged[k]; });
        // 排法：先按今天调用量降序（干过活的都在前），没干活的按前台顺序排后
        rowsA.sort(function (a, b) { return (b.calls - a.calls) || (String(a.key) < String(b.key) ? -1 : 1); });
        if (!rowsA.length) duty.appendChild(el('p', 'quiet', '今天还没有模型调用记录。'));
        rowsA.forEach(function (m) {
          var wrap = el('div', 'duty-card');
          var head = el('div', 'krow');
          var q = m.quota || {};
          var cooling = !!q.cooling_until;
          head.appendChild(el('span', 'dot ' + (cooling ? 'warn' : q.state === 'exhausted' ? 'bad' : q.state === 'unconfigured' ? 'pending' : q.state === 'limited' ? 'warn' : m.calls ? 'ok' : 'pending')));
          head.appendChild(el('span', 'kmain', (m.display || q.display || m.key) + (m.calls ? ('　今天 ' + m.calls + ' 次（成 ' + m.ok + '）') : '　今天没调用')));
          var left = '';
          if (q.limit != null) left = '剩 ' + Math.max(0, (Number(q.limit) - Number(q.used || 0))) + '/' + q.limit + ' ' + (q.limit_unit || '次') + (q.reset_text ? ' · ' + q.reset_text : '');
          else if (q.state_text) left = q.state_text;
          head.appendChild(el('span', 'knum', left));
          wrap.appendChild(head);
          var did = (m.tasks || []).slice(0, 4).map(function (t) { return (taskCn[t.task] || t.task) + '×' + t.calls; }).join('　');
          if (did) wrap.appendChild(el('div', 'quiet', '干了：' + did));
          var pp = (m.planned_primary || []).map(function (x) { return taskCn[x] || x; });
          var pbk = (m.planned_backup || []).map(function (x) { return taskCn[x] || x; });
          if (pp.length || pbk.length) {
            wrap.appendChild(el('div', 'quiet', '岗位：' + (pp.length ? ('主『' + pp.join('、') + '』') : '无主岗') + (pbk.length ? (' · 兜底 ' + pbk.join('、')) : '')));
          }
          if (cooling) wrap.appendChild(el('div', 'quiet', '⚠ ' + (q.state_text || '冷却中')));
          duty.appendChild(wrap);
        });
        duty.appendChild(el('p', 'subtle', '口径：「干了」来自今日真实调用台账（北京日起），「岗位」是实测后的分工计划——没派活不等于失职，说明它的岗位今天没轮到；本机网关（WorkBuddy/千问）额度由电脑客户端管理，这里读不到精确余额。细节在下方「调度细节」折叠里。'));
      }
      // 主区：模型调用顺序（编号 + 状态 + 名称 + 额度剩余），打开第一眼就看到。
      function moveModel(key, dir) {
        api('/m/api/daily/order', { method: 'POST', body: JSON.stringify({ key: key, dir: dir }) })
          .then(function () { loadDaily(); })
          .catch(function (e) { setConn('顺序没改动：' + ((e && e.message) || e)); });
      }
      var mb = $('dailyModels');
      if (mb) {
        mb.textContent = '';
        var models = d.model_order && d.model_order.length ? d.model_order : (d.models || []);
        if (!models.length) mb.appendChild(el('p', 'quiet', '还没有可用的免费模型。'));
        models.forEach(function (m, i) {
          var r = el('div', 'krow');
          var rank = el('span', 'dq-rank' + (i < 2 ? ' top' : ''), String(i + 1));
          r.appendChild(rank);
          var cooling = !!m.cooling_until;
          r.appendChild(el('span', 'dot ' + (cooling ? 'warn' : m.state === 'exhausted' ? 'bad' : m.state === 'unconfigured' ? 'pending' : m.state === 'limited' ? 'warn' : 'ok')));
          var lab = m.display + (m.limit != null ? ('：' + (m.used || 0) + ' / ' + m.limit + ' ' + (m.limit_unit || '次')) : '：' + (m.state_text || (m.configured === false ? '未配置' : '可用')));
          if (m.used_source === 'official') lab += '（官方实时）';
          // 魔搭这类"上限是折算出来的、剩余是官方读的"：两个数来源不同，必须写清楚，不然像算错了
          if (m.official_remaining != null) lab += '（官方余额 ' + m.official_remaining + '）';
          r.appendChild(el('span', 'kmain', lab));
          r.appendChild(el('span', 'knum', m.reset_text || ''));
          // 魔搭的每日高水位结论（够两天才有）单独一行：这是"要不要签到"的事实依据，
          // 塞进 kmain 会把一行撑爆，所以另起一行、只给这一个通道显示。
          if (m.balance_trend_text) {
            var tr = el('div', 'quiet', m.balance_trend_text);
            tr.style.gridColumn = '1 / -1';
            tr.style.marginTop = '4px';
            r.appendChild(tr);
          }
          var up = el('button', 'mini-btn', '↑');
          var dn = el('button', 'mini-btn', '↓');
          up.type = 'button'; dn.type = 'button';
          up.setAttribute('aria-label', '把 ' + m.display + ' 上移一位');
          dn.setAttribute('aria-label', '把 ' + m.display + ' 下移一位');
          up.onclick = function () { moveModel(m.key, -1); };
          dn.onclick = function () { moveModel(m.key, 1); };
          r.appendChild(up); r.appendChild(dn);
          mb.appendChild(r);
        });
        if (models.length) {
          var rst = el('button', 'mini-btn', '恢复默认顺序');
          rst.type = 'button';
          rst.onclick = function () { moveModel('', 0); };
          mb.appendChild(rst);
        }
        var coolingNow = models.filter(function (m) { return !!m.cooling_until; });
        if (coolingNow.length) {
          var clr = el('button', 'mini-btn', '清掉冷却记录');
          clr.type = 'button';
          clr.onclick = function () {
            api('/m/api/daily/order', { method: 'POST', body: JSON.stringify({ action: 'clear_cooldowns' }) })
              .then(function () { loadDaily(); })
              .catch(function (e) { setConn('没清掉：' + ((e && e.message) || e)); });
          };
          mb.appendChild(clr);
        }
        mb.appendChild(el('p', 'subtle', '顺序说明：从上到下依次尝试，第一个成功的就用它；前面额度用完或失败才轮到下一个。↑↓ 可调整顺序，立即生效；WorkBuddy、千问是本机免费/会员额度，需电脑开着网关。这里改的是「你问话时」的顺序，后台批量不看它（见下一块）。'));
        if (coolingNow.length) {
          mb.appendChild(el('p', 'subtle', '有 ' + coolingNow.length + ' 条在冷却：上一轮撞到限流或故障，已自动挪到队尾，到点（或它被试成功一次）就回原位。网关重启、重新登录之后如果它还挂着，点「清掉冷却记录」。'));
        }
      }
      // 批量顺序单独一块：Owner 准则——本机网关日常排最前、榨额度排最后。
      var dob = $('dailyDrainOrder');
      if (dob) {
        dob.textContent = '';
        var dor = d.drain_order || [];
        if (!dor.length) dob.appendChild(el('p', 'quiet', '没有批量顺序数据。'));
        dor.forEach(function (m, i) {
          var r = el('div', 'krow');
          r.appendChild(el('span', 'dq-rank' + (i < 3 ? ' top' : ''), String(i + 1)));
          var cool = d.cooling && d.cooling[m.key];
          r.appendChild(el('span', 'dot ' + (m.configured === false ? 'pending' : cool ? 'warn' : 'ok')));
          var lab = m.display + (m.limit != null ? ('：' + (m.used || 0) + ' / ' + m.limit + ' ' + (m.limit_unit || '次')) : '');
          r.appendChild(el('span', 'kmain', lab));
          r.appendChild(el('span', 'knum', cool ? ('冷却中 · ' + (m.state_text || '')) : (m.state_text || '')));
          dob.appendChild(r);
        });
        dob.appendChild(el('p', 'subtle', '批量先吃「有日额度、不用就作废」的池子（Workers AI 的 10000 neurons、魔搭日发约 250 魔粒、OpenRouter 50 次），本机网关永远垫底——这是你定的准则：日常第一、批量最后。'));
        var bl = d.batch_last;
        if (bl) {
          var why = bl.halted === 'subrequest_budget'
            ? '一次请求的子请求数用满（' + bl.subreq + '/' + bl.cap + '），本轮跑了 ' + bl.jobs_run + ' 件事，剩下的下一轮从断点接着跑'
            : '本轮跑完 ' + bl.jobs_run + ' 件事，没有被打断';
          dob.appendChild(el('p', 'subtle', '上一轮：' + why + ' · 调用 ' + bl.calls + ' 次（含通道重试 ' + bl.attempts + ' 次）'));
        }
      }
      var jb = $('dailyJobs');
      if (jb) {
        jb.textContent = '';
        // 用全天汇总（job_summary），而不是最近 40 行明细——后者大多是 skipped，看不出战绩。
        var jobNames = { insights:'规则洞察', proposals:'小抄候选抽取', proposal_audit:'候选预检（每轮先跑）', gaps:'时间线/追问缺口', followups:'开放回路', weekly_recap:'本周回顾', record_extract:'事实二次抽取', intent_hardening:'意图复核', doc_digest:'档案摘要', synthesis:'当天综合', today_line:'今日一句话', modelscope_checkin:'魔粒签到（每日领 250）', modelscope_spend:'魔粒花完（夜间）' };
        var js = d.job_summary || [];
        if (!js.length) js = (d.jobs || []).map(function (j) { return { job: j.job, calls: j.calls || 0, rows: j.rows_written || 0, ok_runs: j.status === 'ok' || j.status === 'partial' ? 1 : 0, skipped_runs: j.status === 'skipped' ? 1 : 0 }; });
        if (!js.length) jb.appendChild(el('p', 'quiet', '还没有任务记录。'));
        js.forEach(function (j) {
          var did = (j.calls || 0) + (j.rows || 0);
          var r = el('div', 'krow');
          r.appendChild(el('span', 'dot ' + (did > 0 ? 'ok' : 'pending')));
          r.appendChild(el('span', 'kmain', jobNames[j.job] || j.job));
          r.appendChild(el('span', 'knum', did > 0
            ? ('调用 ' + (j.calls || 0) + ' · 产出 ' + (j.rows || 0))
            : ('已检查 · 暂无新活')));
          jb.appendChild(r);
        });
        if (js.length) jb.appendChild(el('p', 'subtle', '“暂无新活”= 该任务检查过、没有符合条件的新素材，不花额度；有新档案或新记录时会自动开跑。'));
        // 2026-11-19：魔粒花完改跑「已派生数据」，口径必须写在面板上——否则只有"调用 N · 产出 0"，
        // 看不出那 N 次到底干了什么（Owner 原话：我的榨干额度究竟都在干些什么，我现在还是不清楚）。
        if (js.some(function (j) { return j.job === 'modelscope_spend'; })) {
          jb.appendChild(el('p', 'subtle', '魔粒花完：档案摘要池已抽空，夜里改跑五段活——候选就地预检 / 小抄体检 / 候选归并建议 / 意图复核魔搭对照 / 本人叙事与人物抽取。只用已派生数据，绝不把微信、账单原文发给魔搭（叙事段只取关键词附近一小段提纯层正文），也绝不自动采纳或下架。“产出”只数写进库的条数；体检与归并的建议在下方「夜间体检给的建议」里，不改你的小抄和候选状态。人物/事件一律进 draft 等你确认。'));
        }
      }
      // 榨干进度：单位分组，一条进度只代表一种单位的一个池子；共享池上限只算一次。
      var dr = d.drain || {};
      var groups = dr.groups || [];
      var db = $('dailyDrain');
      if (db) {
        db.textContent = '';
        if (!groups.length) db.appendChild(el('p', 'quiet', '今天没有带日限额的池子。'));
        groups.forEach(function (g) {
          var bar = el('div', 'drain-bar');
          var i = el('i');
          i.style.width = g.pct + '%';
          bar.appendChild(i);
          db.appendChild(bar);
          db.appendChild(el('p', 'subtle', g.unit + ' 池 已用 ' + g.used + ' / ' + g.limit + '（' + g.pct + '%）· 还剩 ' + g.remaining + (g.shared ? ' · 多模型共享同一份额度' : '')));
          (g.pools || []).forEach(function (p) {
            var r = el('div', 'krow');
            r.appendChild(el('span', 'dot ' + (p.remaining <= 0 ? 'bad' : p.remaining <= p.limit * 0.1 ? 'ok' : 'warn')));
            r.appendChild(el('span', 'kmain', p.display));
            // 「已用」里含估算 token 的次数要标出来：估算只在上游没回 usage 时兜底，不冒充实数。
            var est = p.estimated_calls ? (' · 含估算 ' + p.estimated_calls + ' 次') : '';
            var fail = p.failed_not_counted ? (' · 失败 ' + p.failed_not_counted + ' 次不计') : '';
            // 上游给了权威余额（魔搭魔粒 / OpenRouter 官方计数）就写出来，别让人以为这是 limit-used 推算的
            var off = p.official_remaining != null ? (' · 官方余额 ' + p.official_remaining) : (p.used_source === 'official' ? ' · 官方实时' : '');
            r.appendChild(el('span', 'knum', p.used + '/' + p.limit + ' ' + g.unit + est + fail + off + (p.reset ? ' · ' + p.reset : '')));
            db.appendChild(r);
          });
        });
      }
      var pb = $('dailyPending');
      if (pb) {
        pb.textContent = '';
        var pn = Number(d.pending_proposals || 0), gn = Number(d.pending_gaps || 0);
        if (!pn && !gn) pb.appendChild(el('p', 'quiet', '没有等你处理的。'));
        if (pn) pb.appendChild(el('p', 'subtle', '· 小抄候选待采纳 ' + pn + ' 条 —— 去「一页小抄」看'));
        if (pn) {
          var ad = Number(d.proposals_audited || 0), ap = Number(d.proposals_adopt || 0);
          pb.appendChild(el('p', 'subtle', ad
            ? ('· 其中已预检 ' + ad + '/' + pn + ' 条，建议先采纳 ' + ap + ' 条（预检只是建议，不改状态；剩下的每 10 分钟接着判）')
            : ('· 还没开始预检（每 10 分钟批量里排上了，判完一条排一条）')));
        }
        if (gn) pb.appendChild(el('p', 'subtle', '· 想问你的事 ' + gn + ' 件 —— 去「今天」页回答'));
      }
      var ib = $('dailyIntent');
      if (ib) {
        ib.textContent = '';
        if (d.intent && typeof d.intent.accuracy === 'number') {
          var rr = el('div', 'krow');
          var tot = Number(d.intent.total || d.intent.n || 0);
          rr.appendChild(el('span', 'dot ' + (d.intent.complete === false ? 'warn' : d.intent.accuracy >= 85 ? 'ok' : 'warn')));
          // 复核是分段的（一次请求跑不完 40 多条），没跑完就必须标出来，不能让半份数字看着像当日全量
          rr.appendChild(el('span', 'kmain', '线上样本复核 ' + d.intent.hit + '/' + d.intent.n
            + (d.intent.complete === false && tot > d.intent.n ? ('（共 ' + tot + ' 条，没跑完，下一轮接着）') : '')));
          rr.appendChild(el('span', 'knum', d.intent.accuracy + '%'));
          ib.appendChild(rr);
          (d.intent.miss || []).slice(0, 6).forEach(function (x) {
            ib.appendChild(el('p', 'subtle', '「' + x.t + '」期望 ' + x.want + '，实得 ' + x.got));
          });
        } else {
          ib.appendChild(el('p', 'quiet', '今天还没跑意图复核（每日 06:00 自动跑，或跑一次）。'));
        }
      }
      var db2 = $('dailyFindings');
      if (db2) {
        db2.textContent = '';
        var f = d.drain_findings;
        if (!f) {
          db2.appendChild(el('p', 'quiet', '今晚还没跑（北京 21:00 起每 10 分钟一轮）。这些建议只在魔粒花完时产出，一条都不会自动生效。'));
        } else {
          var fh = f.fact_health;
          if (fh && fh.n) {
            db2.appendChild(el('p', 'subtle', '小抄体检：' + fh.n + ' 条建议 —— 一页小抄只你自己下架，系统不动。'));
            (fh.findings || []).slice(0, 8).forEach(function (x) {
              db2.appendChild(el('p', 'subtle', '·「' + (x.key || '') + '」' + (x.issue || '') + (x.why ? ('：' + x.why) : '')));
            });
          } else db2.appendChild(el('p', 'subtle', '小抄体检：今天没有要报的。'));
          var pm = f.prop_merge;
          if (pm && pm.n) {
            db2.appendChild(el('p', 'subtle', '候选归并建议：' + pm.n + ' 组重复/同义（合并哪条由你点，系统不自动并）。'));
            (pm.groups || []).slice(0, 6).forEach(function (g) {
              db2.appendChild(el('p', 'subtle', '· 建议留 #' + (g.keep || '') + '，同组 ' + ((g.ids || []).join('、')) + (g.auto ? '（正文完全相同）' : '')));
            });
          }
          var nm = f.narrative;
          if (nm) {
            db2.appendChild(el('p', 'subtle', nm.done
              ? ('本人叙事：' + nm.topics + ' 个主题今天都跑过了（人物/事件一律进 draft，等你确认才转正）')
              : ('本人叙事：今天推进到第 ' + nm.cursor + ' / ' + nm.topics + ' 个主题，下一轮接着')));
          }
          var im2 = f.intent_ms;
          if (im2 && typeof im2.acc === 'number') {
            db2.appendChild(el('p', 'subtle', '意图复核·魔搭对照：' + im2.hit + '/' + im2.n + ' = ' + im2.acc + '%（同一套样本，白天走免费链、夜里走魔搭）'));
          }
        }
      }
      var nb = $('dailyInsights');
      if (nb) {
        nb.textContent = '';
        var ins = d.insights || {};
        ['weekly', 'health'].forEach(function (k) {
          var c = ins[k];
          if (c) { var b = el('p', 'subtle', '· ' + (c.title || '') + '：' + String(c.body || '').split('\n')[0].slice(0, 60)); nb.appendChild(b); }
        });
        if (!ins.weekly && !ins.health) nb.appendChild(el('p', 'quiet', '还没有洞察卡。'));
      }
    }).catch(function (e) {
      var s = $('dailySummary'); if (s) s.textContent = '每日额度读取失败：' + ((e && e.message) || '');
    });
  }
  function runDailyOnce() {
    if (!activeKey) return;
    var st = $('dailyRunStatus'); if (st) st.textContent = '正在用免费额度跑一小步…';
    var btn = $('dailyRun'); if (btn) btn.disabled = true;
    var payload = { jobs: ['insights', 'proposals', 'proposal_audit', 'gaps', 'followups', 'weekly_recap', 'record_extract', 'intent_hardening', 'doc_digest'], budget: 20 };
    api('/m/api/daily/run', { method: 'POST', body: JSON.stringify(payload) })
      .then(function (r) {
        if (btn) btn.disabled = false;
        var calls = ((r && r.calls) || 0);
        // 一次请求的子请求数是硬限制，八件事不可能一轮跑完；说清楚"还剩几件、什么时候接着跑"，
        // 别让他以为点一次就全干完了（这就是以前批量莫名失败、面板又没有解释的来源）。
        var left = Number((r && r.jobs_skipped) || 0);
        var msg = '跑完了 · 本次调用 ' + calls + ' 次';
        if (r && r.halted === 'subrequest_budget') {
          msg = '本轮跑了 ' + ((r.results && r.results.length) || 0) + ' 件 · 调用 ' + calls + ' 次'
            + (left ? ('，还有 ' + left + ' 件下一轮接着跑（每 10 分钟自动补，也可再点一次）') : '');
        }
        if (st) st.textContent = msg;
        loadDaily();
      })
      .catch(function (e) { if (btn) btn.disabled = false; if (st) st.textContent = '失败：' + ((e && e.message) || ''); });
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

  function shortReset(s) {
    s = String(s || '');
    var m = s.match(/北京\s*([0-9]{2}:[0-9]{2})/);
    if (m) return m[1] + ' 重置';
    m = s.match(/([0-9]{2}:[0-9]{2})/);
    if (m) return m[1] + ' 重置';
    return s.replace(/^每日\s*/, '');
  }
  function freeQuotaText(m) {
    var bits = [];
    if (m.quota_kind === 'calls' && m.limit) bits.push(m.used + '/' + m.limit + ' 次');
    else if (m.quota_kind === 'neurons' && m.limit) bits.push(m.used + '/' + m.limit + ' neurons');
    else if (m.quota_kind === 'usage' && m.limit) bits.push(m.used + '/' + m.limit + ' points');
    else bits.push('已用 ' + m.used + ' 次');
    if (m.quota_kind === 'calls' || m.quota_kind === 'neurons') {
      var r = shortReset(m.reset_text);
      if (r) bits.push(r);
    } else if (m.state_text && m.state_text !== '可用') {
      bits.push(m.state_text);
    }
    return bits.join(' · ');
  }
  // 免费额度不再单独一张表：并进每个模型行的第二行，只留“已用/上限/重置”三项。
  function loadFreeQuotaPlan() {
    if (!activeKey) return;
    api('/m/api/quota').then(function (d) {
      var p = d.free_quota;
      if (!p) return;
      var by = {};
      (p.models || []).forEach(function (m) {
        var k = m.provider;
        if (!k) return;
        (by[k] = by[k] || []).push(m);
      });
      Object.keys(quotaRows).forEach(function (k) {
        var sub = quotaRows[k].sub;
        if (!sub) return;
        var ms = by[k] || [];
        var parts = [];
        ms.forEach(function (m) {
          var t = freeQuotaText(m);
          if (t && parts.indexOf(t) < 0) parts.push(t);
        });
        sub.textContent = parts.join(' · ');
      });
    }).catch(function () {});
  }

  // ---------- 健康：昨日同步提醒、一键上传、日报 ----------
  // 首页手动上传走“强制版”：忽略今天的每日守卫，失败/补传时能重试。
  // 微信自动化仍执行守卫版「LifeOS健康上传」。
  var HEALTH_SHORTCUT = 'LifeOS健康上传（强制）';
  var healthAnalyzing = false;
  function healthShortcutUrl() {
    return 'shortcuts://run-shortcut?name=' + encodeURIComponent(HEALTH_SHORTCUT);
  }
  function openHealthShortcut() {
    setConn('正在打开 Shortcuts…');
    window.location.href = healthShortcutUrl();
  }
  function analyzeHealth() {
    if (healthAnalyzing) return;
    healthAnalyzing = true;
    setConn('正在生成健康日报…');
    api('/m/api/health/analyze', { method: 'POST', body: JSON.stringify({}) }).then(function (d) {
      healthAnalyzing = false;
      if (d && d.ok) {
        setConn('健康日报已生成');
        loadHealthReport();
        tLoadPh();
      } else {
        setConn('健康日报生成失败：' + ((d && d.code) || 'unknown'));
      }
    }).catch(function (e) {
      healthAnalyzing = false;
      setConn('健康日报生成失败：' + (e && e.message));
    });
  }
  function loadHealthReport() {
    var box = $('hReport');
    if (!box) return;
    box.textContent = '';
    if (!activeKey) { box.appendChild(el('p', 'quiet', '请先输入访问密钥。')); return; }
    box.appendChild(el('p', 'quiet', '加载中…'));
    api('/m/api/health/latest').then(function (d) {
      box.textContent = '';
      if (!d || !d.ok) { box.appendChild(el('p', 'subtle', '健康日报暂不可用。')); return; }
      if (!d.day) {
        box.appendChild(el('p', 'subtle', '还没有健康数据。先点上方的「一键上传」。'));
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
      var exLine = el('p', 'subtle', '');
      exLine.id = 'healthExLine';
      box.appendChild(exLine);
      exRender();
    }).catch(function () {
      box.textContent = '';
      box.appendChild(el('p', 'subtle', '健康日报读取失败。'));
    });
  }

  // ---------- 运动微习惯：点一下计 1 次，停 3 秒自动存一组（2026-11-12） ----------
  // 微习惯原则：1 个就算当天达标；达标后按钮变 ✓，可继续点着加练；
  // 断一天不清零历史、不责备。只存组（北京日期 + 动作 + 次数）。
  /* EX_SRC_BEGIN */
  var EX_KINDS = { pushup: '俯卧撑', squat: '深蹲', highknee: '高抬腿' };
  function exNewState() {
    return { date: '', done: false, totals: {}, streak: 0, loaded: false, pendingKind: '', pendingReps: 0 };
  }
  function exTotal(st) {
    var t = 0;
    for (var k in EX_KINDS) t += Number(st.totals[k] || 0);
    return t + (st.pendingKind ? st.pendingReps : 0);
  }
  // 点一下：同动作累加；换动作时把上一组立即交出去存。返回要存的组或 null。
  function exTapState(st, kind) {
    var flush = null;
    if (st.pendingKind && st.pendingKind !== kind && st.pendingReps > 0) {
      flush = { kind: st.pendingKind, reps: st.pendingReps };
      st.pendingKind = kind; st.pendingReps = 1;
    } else if (st.pendingKind === kind) {
      st.pendingReps += 1;
    } else {
      st.pendingKind = kind; st.pendingReps = 1;
    }
    return flush;
  }
  function exSaved(st, d) {
    st.date = d.date || st.date;
    st.done = !!d.done;
    st.totals = d.totals || {};
    st.streak = Number(d.streak || 0);
    st.loaded = true;
    // 注意：绝不清 pending——存上一组的同时用户可能已开始新一组，
    // 响应回来把新组清掉就是丢计数（实测真视口验收抓到过这个竞态）。
    return st;
  }
  function exSummaryText(st) {
    var parts = [];
    for (var k in EX_KINDS) if (Number(st.totals[k] || 0) > 0) parts.push(EX_KINDS[k] + '×' + st.totals[k]);
    return parts.join(' · ');
  }
  /* EX_SRC_END */
  var exSt = exNewState();
  var exTimer = 0, exRetry = 0;

  function exRender() {
    if (!exSt) return; // applyPosture 首次调用时状态还没初始化
    var total = exTotal(exSt);
    var ico = document.querySelector('#btnExercise .ex-ico');
    if (ico) ico.style.display = exSt.done ? 'none' : '';
    $('exDone').hidden = !exSt.done;
    $('exDoneN').textContent = String(total);
    Array.prototype.forEach.call(document.querySelectorAll('.ex-btn'), function (b) {
      var k = b.getAttribute('data-kind');
      var n = Number(exSt.totals[k] || 0) + (exSt.pendingKind === k ? exSt.pendingReps : 0);
      var badge = b.querySelector('.ex-n');
      if (badge) { badge.textContent = n > 0 ? String(n) : ''; badge.hidden = n <= 0; }
    });
    var hl = $('healthExLine');
    if (hl) hl.textContent = '运动：' + (exSt.done
      ? (exSummaryText(exSt) + ' · 连续 ' + exSt.streak + ' 天')
      : '今天还没有练，1 个就算达标');
  }
  function exSend(set) {
    kit('exercise/log', { method: 'POST', body: JSON.stringify({ kind: set.kind, reps: set.reps }) }).then(function (d) {
      if (d && d.ok) {
        var firstToday = !exSt.done;
        exSaved(exSt, d);
        exRender();
        if (firstToday && exSt.done) {
          var btn = $('btnExercise');
          btn.classList.remove('celebrate');
          void btn.offsetWidth;
          btn.classList.add('celebrate');
          setConn('今天已达标：' + (EX_KINDS[set.kind] || '运动') + '×' + set.reps +
            (exSt.streak > 1 ? ' · 连续 ' + exSt.streak + ' 天' : ''));
        }
      } else {
        exQueueRetry(set);
      }
    }).catch(function () { exQueueRetry(set); });
  }
  function exQueueRetry(set) {
    // 存失败：次数放回待存，5 秒后自动重试，计数不丢
    if (!exSt.pendingKind) { exSt.pendingKind = set.kind; exSt.pendingReps = set.reps; }
    else if (exSt.pendingKind === set.kind) { exSt.pendingReps += set.reps; }
    else { exSt.totals[set.kind] = Number(exSt.totals[set.kind] || 0) + set.reps; }
    exRender();
    setConn('运动记录还没存上，自动重试中');
    clearTimeout(exRetry);
    exRetry = setTimeout(function () { if (exSt.pendingKind) exFlushPending(); }, 5000);
  }
  function exFlushPending() {
    clearTimeout(exTimer); exTimer = 0;
    if (!exSt.pendingKind || exSt.pendingReps <= 0) return;
    var set = { kind: exSt.pendingKind, reps: exSt.pendingReps };
    exSt.pendingKind = ''; exSt.pendingReps = 0;
    exRender();
    exSend(set);
  }
  function exTap(kind, btn) {
    if (!activeKey) { setConn('请先在设置里填访问密钥'); openDrawer(setDrawer); return; }
    // 跨天保护：页面一直开着到了第二天，状态归零重新来
    var bjNow = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if (exSt.loaded && exSt.date && exSt.date !== bjNow) { exSt = exNewState(); exLoad(); }
    var flush = exTapState(exSt, kind);
    if (flush) exSend(flush);
    clearTimeout(exTimer);
    exTimer = setTimeout(exFlushPending, 3000);
    if (btn) { btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); }
    exRender();
  }
  function exLoad() {
    if (!activeKey) return;
    kit('exercise/today').then(function (d) {
      if (d && d.ok) { exSaved(exSt, d); exRender(); }
    }).catch(function () { /* 表还没建好时不打扰 */ });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.ex-btn'), function (b) {
    b.addEventListener('click', function () { exTap(b.getAttribute('data-kind'), b); });
  });
  // ---- 训练弧：同一套 exPanel/ex-btn，按姿态换圆心与方向 ----
  //   外屏(cover)：圆心=右下训练钮，左侧放射 10:30/9:00/7:30（ARC_COVER_ANG）
  //   横屏/电脑(wide)：圆心=左上角「运动」钮，右下放射（ARC_WIDE_ANG）——2026-11-23 Owner 定
  //   dy 取负号因为屏幕 y 向下而角度用数学系（逆时针为正）。
  var arcPanel = $('exPanel'), btnEx = $('btnExercise'), wideEx = $('wideExercise'), arcOpen = false;
  var ARC_COVER_ANG = [155, 110, 65];   // 左上 / 上偏左 / 右上，避开右边缘被裁
  // 右下扇形（负角→dy 向下）：俯卧撑(右偏下)/深蹲(右下)/高抬腿(左下)。
  // 2026-11-23 真机反馈：①三钮互相遮挡→间隔 35°、半径 122（弧距≈74px）；
  // ②俯卧撑压住「记录」钮、高抬腿要跟「运动」钮左对齐→整体再顺时针转约 13°：
  //   俯卧撑 dx118,dy30→dx109,dy55（下移避开记录钮）；高抬腿 dx13,dy121→dx-15,dy121（左移对齐运动钮左缘）。
  var ARC_WIDE_ANG = [-27, -62, -97];
  function arcAnchor() {
    return document.body.classList.contains('posture-wide') ? wideEx : btnEx;
  }
  function arcLayout(final) {
    if (!arcPanel) return;
    var anchor = arcAnchor();
    if (!anchor) return;
    var wide = document.body.classList.contains('posture-wide');
    var r = anchor.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var R = wide ? 122 : 94;   // 横屏弧半径更大，三钮间距充足（竖屏维持原 94）
    var angs = wide ? ARC_WIDE_ANG : ARC_COVER_ANG;
    var btns = arcPanel.querySelectorAll('.ex-btn');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i], a = angs[i] * Math.PI / 180;
      var dx = Math.cos(a) * R, dy = -Math.sin(a) * R;
      b.style.left = cx + 'px'; b.style.top = cy + 'px';
      if (final) {
        b.style.transform = 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px)) scale(1.12)';
        b.style.transitionDelay = (i * 55) + 'ms';
      } else {
        b.style.transform = 'translate(-50%, -50%) scale(.2)';
        b.style.transitionDelay = '0ms';
      }
    }
  }
  function arcOpenFn() {
    if (!arcPanel) return;
    arcPanel.hidden = false; arcLayout(false); document.body.classList.add('ex-open'); arcOpen = true;
    void arcPanel.offsetWidth;
    // 用 rAF + setTimeout 双保险：部分 iOS 26 WebView 里点击当帧的 rAF 会被推迟到键盘/滚动之后，
    // 弧会停在 scale(.2) 看不见。setTimeout 兜底确保一定会走到展开位置。
    function reveal() { if (arcOpen) arcLayout(true); }
    if (window.requestAnimationFrame) requestAnimationFrame(reveal);
    setTimeout(function () { if (arcOpen) reveal(); }, 24);
  }
  function arcCloseFn() {
    if (!arcOpen) return;
    arcOpen = false; arcLayout(false); document.body.classList.remove('ex-open');
    setTimeout(function () { if (!arcOpen && arcPanel) arcPanel.hidden = true; }, 420);
  }
  // 统一开合：竖屏训练钮 / 横屏运动钮都走这里；传锚点是为了点开合钮时不被"点外部关闭"误伤。
  function arcToggleFn(anchor) {
    if (arcOpen && arcAnchor() === anchor) arcCloseFn();
    else { if (arcOpen) arcCloseFn(); arcOpenFn(); }
  }
  if (btnEx) btnEx.addEventListener('click', function () { arcToggleFn(btnEx); });
  document.addEventListener('click', function (e) {
    if (!arcOpen) return;
    if (e.target.closest && (e.target.closest('#exPanel') || e.target.closest('#btnExercise') || e.target.closest('#wideExercise'))) return;
    arcCloseFn();
  });
  window.addEventListener('resize', function () { if (arcOpen) arcCloseFn(); });
  // 刷新按钮（App 里没有地址栏/下拉刷新，用它手动刷新取最新）
  var btnRefresh = $('btnRefresh');
  if (btnRefresh) btnRefresh.addEventListener('click', function () { location.reload(); });
  // ---------- 今日成本：只留一行，和模型额度同一个面板 ----------
  function loadCost() {
    var box = $('costBox'); box.textContent = '';
    if (!activeKey) { box.appendChild(el('p', 'quiet', '请先输入访问密钥。')); return; }
    api('/m/api/cost').then(function (c) {
      box.textContent = '';
      var spent = Number(c.spent_today_rmb || 0), limit = Number(c.budget_rmb || 0.5);
      var head = el('div', 'krow');
      head.appendChild(el('div', 'kmain', '今日 ¥' + spent.toFixed(2) + ' / ¥' + limit.toFixed(2)));
      head.appendChild(el('div', 'knum', (c.calls_today || 0) + ' 次'));
      box.appendChild(head);
    }).catch(function () {
      box.textContent = '';
      box.appendChild(el('p', 'quiet', '成本读不到'));
    });
  }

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
    loadDaily();
    exLoad();
  });

  $('keyCopy').addEventListener('click', function () {
    var k = activeKey || '';
    try { k = localStorage.getItem(KEY_STORE) || k; } catch (e) {}
    if (!k) { $('keyCopyStatus').textContent = '本机还没有密钥，请先输入并保存。'; return; }
    var done = function () {
      $('keyCopyStatus').textContent = '已复制。粘贴到快捷指令的 Authorization 里，前面保留 Bearer 和一个空格。';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(k).then(done).catch(function () {
        $('keyCopyStatus').textContent = '复制失败，请长按密钥输入框手动复制。';
      });
    } else {
      $('keyCopyStatus').textContent = '复制失败，请长按密钥输入框手动复制。';
    }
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
    ['guideFold', '使用说明'], ['quotaFold', '模型额度'],
    ['archiveFold', '档案库'], ['uploadFold', '数据增补'], ['bigFold', '后台任务'],
    ['factFold', '一页小抄'], ['insightFold', '模型洞察'],
    ['timelineFold', '时间线'], ['exportFold', '带走我的数据'], ['moduleFold', '模块开关'],
    ['uiFold', '界面编排'], ['keyFold', '访问密钥']
  ];
  var panelCfg = null;
  // 四个分组的标题节点：在脚本首次执行、DOM 还没被任何重排动过时缓存下来。
  // 2026-11-06 修复：旧 applyPanels 只 appendChild 各个 fold，标题不参与重排，
  // 结果三个分组标题被挤到前面连成一串、条目全平铺在后面（Owner 截图圈出的那块）。
  var GROUP_NODES = Array.prototype.slice.call($('setDrawer').querySelectorAll('.set-group'));
  // 1-5 设置拆分（2026-11-21）：用户设置留前四组；额度/意图/榨额度/模型/编排
  // 这些「开发者控制台」统一进第五组「高级 · 实验室」，普通用户不再和日常设置混看。
  var PANEL_GROUPS = [
    ['常用', ['guideFold', 'moduleFold']],
    ['档案与数据', ['archiveFold', 'uploadFold', 'bigFold']],
    ['事实与洞察', ['factFold', 'exportFold']],
    ['界面与接入', ['keyFold']],
    ['高级 · 实验室', ['quotaFold', 'insightFold', 'timelineFold', 'uiFold']]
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
      var defs = {};
      PANEL_DEFS.forEach(function (x) { defs[x[0]] = x[1]; });
      var cfg = (d.config && d.config.panels) || [];
      var seen = {};
      // 云端旧编排里可能还有已合并/删除的条目（升级记录、免费额度表、今日成本）；
      // 这里只保留当前真实存在的 fold，名字以当前定义为准。
      panelCfg = cfg.filter(function (p) { return p && defs[p.id]; }).map(function (p) {
        seen[p.id] = true;
        return { id: p.id, name: defs[p.id], visible: p.visible !== false, open: p.open === true };
      });
      PANEL_DEFS.forEach(function (x) {
        if (!seen[x[0]]) panelCfg.push({ id: x[0], name: x[1], visible: true, open: false });
      });
      applyPanels(); renderUiPanels();
    }).catch(function () {});
  }

  // 使用指南：云端优先，取不到就用页面自带兜底（没填密钥也能看）
  var GUIDE_FALLBACK = [
    '# 使用说明（精简版）',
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
    '- **常用**：使用说明、模型额度（含今日成本与免费额度）。健康数据只在今天页「健康」一处查看。',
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
  // 云端「界面编排」已停用：面板顺序改成写死在页面里，不再从 KV 拉配置重排（也就不再产 ui_change 卡）。

  // ---------- 启动即空白新会话（2026-11-22 Owner 定，对齐 DeepSeek App）----------
  // 以前这里会从 localStorage 恢复上次对话、启动还会 pullSession 从云端拉回来——
  // 每次打开都是"上次的尾巴"，像没清理过的草稿纸。现在默认永远新会话：
  //   · 历史不丢：都在左侧「对话记录」里，点开即回看、续写（switchSession）；
  //   · 不主动清 CHAT_STORE：从历史会话点开时它本来就要写回，冷启动不读它就等于空白；
  //   · sessionId 照常新生成（见上文 SESSION_STORE 逻辑），旧会话照常可查可续。
  // 恢复代码整块停用，防止"刷新又跳回上次对话"的反馈再次出现。
  // （原实现：if (chatHistory.length) { chatHistory.forEach(...) } —— 2026-11-22 停用）

  // pullSession 已随"启动即空白新会话"一起停用（2026-11-22）：
  // 以前本机无记录时还会从云端把上次对话拉回当前屏，现在统一从「对话记录」点开。
  // （原实现约 14 行 /m/api/session/load 逻辑，git 可查，不留死代码。）
  // 正在删除/已删除的会话 id：pushSession 的任何上传路径都要跳过它们，
  // 否则删除请求返回前的定时器竞态会把旧消息重新写回云端（删了又出现的根因之一）。
  var deletedSids = Object.create(null);
  function pushSession() {
    if (!activeKey || !chatHistory.length) return;
    if (pushSession.timer) clearTimeout(pushSession.timer);
    // 快照 sessionId 与消息：切换会话后 timer 才触发时，不能把旧会话消息写进新 id。
    var sidAtPush = sessionId;
    var msgsAtPush = chatHistory.slice(-40);
    pushSession.timer = setTimeout(function () {
      pushSession.timer = null;
      if (!sidAtPush || !msgsAtPush.length || deletedSids[sidAtPush]) return;
      api('/m/api/session/save', {
        method: 'POST',
        body: JSON.stringify({ session_id: sidAtPush, messages: msgsAtPush })
      }).catch(function () {});
    }, 2500);
  }
  // 取消未触发的防抖上传（切换/删除会话时用，避免旧消息延时写进新会话）。
  function cancelPushTimer() {
    if (pushSession.timer) { clearTimeout(pushSession.timer); pushSession.timer = null; }
  }
  // 立即推送指定会话（快照 sid/消息，不受后续 sessionId 变化影响）。
  function pushSessionNow(sid, msgs) {
    var s = sid || sessionId, m = msgs || chatHistory;
    if (!activeKey || !m.length || !s || deletedSids[s]) return Promise.resolve();
    return api('/m/api/session/save', {
      method: 'POST',
      body: JSON.stringify({ session_id: s, messages: m.slice(-40) })
    }).catch(function () {});
  }

  // ---------- 对话记录（会话列表）----------
  // 标题：从该会话最早一条用户消息取前 20 字（后端 sessionList 已带 preview，纯规则、0 token）。
  function sessTitle(preview) {
    var s = String(preview || '').replace(/\s+/g, ' ').trim();
    if (!s) return '新对话';
    // 旧数据里有 UTF-8 被按 Latin-1 误解码的乱码（iõn? ?µïü? 这类）。
    // 只修显示、不改云端数据：替换字符/? 与诡异拉丁字母比例过高时给兜底标题。
    var bad = (s.match(/[\uFFFD?]/g) || []).length + (s.match(/[ÃÂÐÑõïðñü]/g) || []).length;
    if (bad / s.length > 0.25) return '（无法显示的旧对话）';
    // 按码点截断，避免 slice 切断 emoji/代理对产生新乱码。
    var chars = Array.from(s);
    return chars.length > 20 ? (chars.slice(0, 20).join('') + '…') : s;
  }

  // 用一批消息重绘当前对话（不写 localStorage 之外，也不改档案层）。
  function renderConversation(msgs) {
    chat.textContent = '';
    chatHistory = [];
    empty = null;
    if (!msgs || !msgs.length) {
      var ep = el('div', 'empty');
      ep.appendChild(el('p', 't', '一段新对话。说一句，或问一句；点亮「回忆」，口述会逐字存进原版回忆录。'));
      chat.appendChild(ep);
      saveChat();   // 必须写空盘：否则删除/新建后 localStorage 仍留旧消息，刷新又被读回来
      return;
    }
    msgs.forEach(function (m) {
      if (m.r === 'u') {
        var row = el('div', 'msg user');
        row.appendChild(el('div', 'bubble', m.t));
        chat.appendChild(row);
        chatHistory.push({ r: 'u', t: m.t, k: m.k, ts: m.ts });
      } else {
        addAi(m.t, null, m.meta || '', true,
          { understanding: m.und, question: m.uq, cites: m.cites });
        chatHistory.push({ r: 'a', t: m.t, meta: m.meta || '', und: m.und || '', uq: m.uq || '', cites: m.cites || [], k: m.k, ts: m.ts });
      }
    });
    saveChat();
    chat.scrollTop = chat.scrollHeight;
  }

  // 切换到一个会话：先把当前会话推上云保底 → 写本机 sessionId → 拉回消息重绘。
  function switchSession(id) {
    if (!id || id === sessionId) { closeDrawers(); return; }
    closeDrawers(); setConn('切换对话中…');
    // 先取消防抖、快照当前会话，避免旧 timer 把旧消息延时写进即将切换到的新会话。
    cancelPushTimer();
    var fromSid = sessionId, fromMsgs = chatHistory.slice();
    pushSessionNow(fromSid, fromMsgs).then(function () {
      return api('/m/api/session/load?session_id=' + encodeURIComponent(id) + '&limit=200', { method: 'GET' });
    }).then(function (d) {
      sessionId = id;
      try { localStorage.setItem(SESSION_STORE, sessionId); } catch (e) {}
      var ms = (d && d.messages) || [];
      renderConversation(ms);
      var firstU = '';
      for (var i = 0; i < ms.length; i++) { if (ms[i].r === 'u') { firstU = ms[i].t; break; } }
      setConn('已切到「' + sessTitle(firstU) + '」');
      // 切换后刷新列表，让蓝色高亮落在当前会话（之前只在打开时拉一次，高亮会错位）。
      if (sessList.dataset.loaded) loadSessList();
    }).catch(function (e) {
      setConn('切换失败：' + ((e && e.message) || '稍后再试'));
    });
  }

  // 新建对话：把当前推上云 → 生成新 sessionId → 清空视图。
  function newSession() {
    closeDrawers();
    cancelPushTimer();
    var fromSid = sessionId, fromMsgs = chatHistory.slice();
    pushSessionNow(fromSid, fromMsgs).then(function () {
      sessionId = 'S' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      try { localStorage.setItem(SESSION_STORE, sessionId); } catch (e) {}
      renderConversation([]);
      setConn('新对话已开始');
      if (sessList.dataset.loaded) loadSessList();
      try { input && input.focus(); } catch (e) {}
    });
  }

  // 会话列表缓存，供搜索框本地过滤（不重复打接口）。
  var sessCache = [];
  function sessDayLabel(v) {
    var ms = utcMs(v);
    if (ms === null) return '更早';
    var d = new Date(ms + 480 * 60000), now = new Date(Date.now() + 480 * 60000);
    var day = function (x) { return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()); };
    var diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff <= 0) return '今天';
    if (diff === 1) return '昨天';
    if (diff <= 7) return '7 天内';
    if (diff <= 30) return '30 天内';
    return d.getUTCFullYear() + ' 年 ' + (d.getUTCMonth() + 1) + ' 月';
  }
  function renderSessList() {
    var q = ($('sessQ') && $('sessQ').value || '').trim().toLowerCase();
    var list = sessCache.filter(function (s) {
      if (!q) return true;
      var title = sessTitle(s.preview);
      return title.toLowerCase().indexOf(q) >= 0 || String(s.preview || '').toLowerCase().indexOf(q) >= 0;
    });
    sessList.textContent = '';
    if (!list.length) {
      sessList.appendChild(el('div', 'sess-empty', q ? '没找到匹配的对话。' : '还没有历史对话，聊几句就有了。'));
      return;
    }
    var lastGroup = '';
    list.forEach(function (s) {
      var id = String(s.session_id || '');
      var grp = sessDayLabel(s.last);
      if (grp !== lastGroup) {
        sessList.appendChild(el('div', 'sess-group', grp));
        lastGroup = grp;
      }
      var row = el('div', 'sess-item' + (id === sessionId ? ' cur' : ''));
      var body = el('div', 'body');
      body.appendChild(el('div', 'tt sess-title', sessTitle(s.preview)));
      body.appendChild(el('div', 'tm', (s.n || 0) + ' 条 · ' + bjText(s.last)));
      row.appendChild(body);
      var del = el('button', 'sess-del-btn', '✕');
      del.type = 'button';
      del.setAttribute('aria-label', '删除这条对话');
      del.title = '删除这条对话';
      del.addEventListener('click', function (ev) {
        ev.stopPropagation();
        deleteSession(id);
      });
      row.appendChild(del);
      row.addEventListener('click', function () { switchSession(id); });
      sessList.appendChild(row);
    });
  }
  function deleteSession(id) {
    if (!id || id === 'default') { setConn('这条对话不能删'); return; }
    if (!confirm('删除这条对话？云端记录会一并删除，无法恢复。')) return;
    setConn('删除中…');
    // 立即封禁该会话的任何上传，并取消未触发的防抖——封住"删了又被写回"的竞态。
    deletedSids[id] = 1;
    cancelPushTimer();
    api('/m/api/session/delete', { method: 'POST', body: JSON.stringify({ session_id: id }) })
      .then(function () {
        sessCache = sessCache.filter(function (s) { return String(s.session_id || '') !== id; });
        if (id === sessionId) {
          // 删的是当前会话：换到全新空会话，并显式清空本地 localStorage 的聊天。
          // renderConversation([]) 现已写空盘，这里再 saveChat 双保险。
          sessionId = 'S' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
          try { localStorage.setItem(SESSION_STORE, sessionId); } catch (e) {}
          renderConversation([]);
          saveChat();
        }
        renderSessList();
        setConn('已删除');
      })
      .catch(function (e) {
        delete deletedSids[id];   // 删除失败则解封，允许正常上传
        setConn('删除失败：' + ((e && e.message) || '稍后再试'));
      });
  }
  // 加载/刷新会话列表（按钮入口与左滑手势共用）。
  function loadSessList() {
    if (!activeKey) { setConn('请先设置访问密钥'); return; }
    sessList.textContent = '';
    sessList.appendChild(el('p', 'quiet', '加载中…'));
    api('/m/api/session/list', { method: 'GET' }).then(function (d) {
      sessCache = (d && d.sessions) || [];
      sessList.dataset.loaded = '1';
      renderSessList();
    }).catch(function (e) {
      sessList.textContent = '';
      sessList.appendChild(el('div', 'sess-empty', '读取失败：' + ((e && e.message) || '稍后再试')));
    });
  }
  (function () {
    var q = $('sessQ');
    if (q) q.addEventListener('input', function () { if (sessList.dataset.loaded) renderSessList(); });
  })();
  // 对话记录只靠左缘右滑手势打开（手势 IIFE 里 openDrawer + loadSessList），主页不再放按钮。
  $('sessNew').addEventListener('click', newSession);

  // ---------- 诊断浮层（?diag=1 门控；正常访问完全不加载、零副作用）----------
  // 用途：在 iPhone Duo 外屏真机上量真实视口 / safe-area / display-mode / 姿态 / 分段，
  // 不再靠猜宽度定姿态。自包含 IIFE + 独立注入样式，不动正常 UI；可复制/刷新/关闭。
  (function () {
    var loc = window.location || {};
    var q = loc.search || '', h = loc.hash || '';
    if (q.indexOf('diag=1') < 0 && h.indexOf('diag') < 0) return;

    var st = document.createElement('style');
    st.textContent = '#diagBox{position:fixed;left:8px;bottom:8px;z-index:99999;width:min(92vw,380px);max-height:64vh;display:flex;flex-direction:column;background:#14161C;color:#E8EAF0;border:1px solid #2A2E3A;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.45);font:11px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow:hidden}'
      + '#diagBox .dh{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid #2A2E3A;background:#1B1E27}'
      + '#diagBox .dh b{flex:1;font-size:12px;color:#7C93FF;letter-spacing:.3px}'
      + '#diagBox .dh button{border:1px solid #33384A;background:#232734;color:#E8EAF0;border-radius:7px;padding:3px 9px;font:inherit;cursor:pointer}'
      + '#diagBox .dh button:active{background:#2E3342}'
      + '#diagBox .db{flex:1;overflow:auto;padding:8px 10px}'
      + '#diagBox .db div{margin:1px 0}'
      + '#diagBox .db::-webkit-scrollbar{width:8px}'
      + '#diagBox .db::-webkit-scrollbar-track{background:#1B1E27}'
      + '#diagBox .db::-webkit-scrollbar-thumb{background:#3A4152;border-radius:4px}'
      + '#diagBox .db::-webkit-scrollbar-thumb:hover{background:#4D6BFE}'
      + '#diagBox .k{color:#8A93A6}#diagBox .v{color:#E8EAF0;word-break:break-word}#diagBox .hi{color:#7C93FF;font-weight:600}'
      + '#diagToast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100000;background:#22A06B;color:#fff;padding:6px 14px;border-radius:8px;font:12px var(--ui);opacity:0;transition:opacity .2s;pointer-events:none}';
    document.head.appendChild(st);

    function mq(q) { try { return (window.matchMedia && matchMedia(q).matches) ? 'Y' : 'N'; } catch (e) { return '?'; } }
    function probeSafe() {
      var d = document.createElement('div');
      d.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-right:env(safe-area-inset-right);padding-bottom:env(safe-area-inset-bottom);padding-left:env(safe-area-inset-left)';
      document.body.appendChild(d);
      var c = getComputedStyle(d);
      var r = [c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft];
      document.body.removeChild(d);
      return r;
    }
    function dm() {
      var modes = ['standalone', 'fullscreen', 'minimal-ui', 'browser'];
      for (var i = 0; i < modes.length; i++) if (mq('(display-mode: ' + modes[i] + ')') === 'Y') return modes[i];
      if (navigator.standalone) return 'standalone(navigator)';
      return 'browser?';
    }
    function segs() {
      var s = (window.visualViewport && window.visualViewport.segments) || (window.viewport && window.viewport.segments);
      if (!s) return 'unsupported';
      try {
        var out = [];
        for (var i = 0; i < s.length; i++) out.push(Math.round(s[i].width) + 'x' + Math.round(s[i].height) + '@' + Math.round(s[i].left) + ',' + Math.round(s[i].top));
        return s.length + ' [' + out.join(' | ') + ']';
      } catch (e) { return 'err'; }
    }
    function dp() {
      var d = navigator.devicePosture;
      if (!d) return 'unsupported';
      try { return (d.type || '?') + (d.angle != null ? ' ' + d.angle + 'deg' : ''); } catch (e) { return 'err'; }
    }
    function postureInfo() {
      var p = (typeof posture === 'function') ? posture() : '?';
      var w = (typeof MQ_WIDE !== 'undefined' && MQ_WIDE.matches) ? 'Y' : 'N';
      var c = (typeof MQ_COVER !== 'undefined' && MQ_COVER.matches) ? 'Y' : 'N';
      var ar = (typeof screenAspect === 'function') ? screenAspect().toFixed(3) : '?';
      return p + '  (JS: inW' + (window.innerWidth || 0) + ' sAR' + ar + ' · MQ wide:' + w + ' cover:' + c + ')';
    }
    function snap() {
      var vv = window.visualViewport || {};
      var so = screen.orientation || {};
      var sa = probeSafe();
      var bm = document.querySelector('meta[name=lifeos-build]');
      var orient = so.type || (mq('(orientation:portrait)') === 'Y' ? 'portrait' : 'landscape');
      return [
        ['build', bm ? bm.content : '?'],
        ['time', new Date().toISOString()],
        ['display-mode', dm()],
        ['innerW×H', innerWidth + ' × ' + innerHeight],
        ['aspect', (innerWidth / Math.max(1, innerHeight)).toFixed(3)],
        ['outerW×H', outerWidth + ' × ' + outerHeight],
        ['clientW×H', document.documentElement.clientWidth + ' × ' + document.documentElement.clientHeight],
        ['screen', screen.width + ' × ' + screen.height + '  avail ' + screen.availWidth + '×' + screen.availHeight],
        ['DPR', String(devicePixelRatio)],
        ['orientation', orient + (so.angle != null ? ' ' + so.angle + 'deg' : '')],
        ['visualViewport', Math.round(vv.width || 0) + '×' + Math.round(vv.height || 0) + '  scale=' + (vv.scale || 1) + '  off=' + Math.round(vv.offsetLeft || 0) + ',' + Math.round(vv.offsetTop || 0)],
        ['safe T/R/B/L', sa.join(' / ')],
        ['posture()', postureInfo()],
        ['devicePosture', dp()],
        ['segments', segs()],
        ['horiz-seg:2', mq('(horizontal-viewport-segments: 2)')],
        ['vert-seg:2', mq('(vertical-viewport-segments: 2)')],
        ['posture:folded', mq('(device-posture: folded)')],
        ['UA', navigator.userAgent]
      ];
    }
    function text() {
      var a = snap(), out = '';
      for (var i = 0; i < a.length; i++) out += a[i][0] + ': ' + a[i][1] + '\n';
      return out;
    }

    var box = document.createElement('div'); box.id = 'diagBox';
    var dh = document.createElement('div'); dh.className = 'dh';
    var title = document.createElement('b'); title.textContent = 'LifeOS 诊断';
    var bCopy = document.createElement('button'); bCopy.textContent = '复制';
    var bRef = document.createElement('button'); bRef.textContent = '刷新';
    var bClose = document.createElement('button'); bClose.textContent = '关闭';
    dh.appendChild(title); dh.appendChild(bCopy); dh.appendChild(bRef); dh.appendChild(bClose);
    var db = document.createElement('div'); db.className = 'db';
    box.appendChild(dh); box.appendChild(db); document.body.appendChild(box);

    function render() {
      var a = snap(); db.textContent = '';
      for (var i = 0; i < a.length; i++) {
        var line = document.createElement('div');
        var k = document.createElement('span'); k.className = 'k'; k.textContent = a[i][0] + ': ';
        var hot = (a[i][0] === 'posture()' || a[i][0] === 'innerW×H' || a[i][0] === 'display-mode' || a[i][0] === 'safe T/R/B/L');
        var v = document.createElement('span'); v.className = hot ? 'v hi' : 'v'; v.textContent = a[i][1];
        line.appendChild(k); line.appendChild(v); db.appendChild(line);
      }
    }
    function toast(msg) {
      var t = document.createElement('div'); t.id = 'diagToast'; t.textContent = msg; document.body.appendChild(t);
      requestAnimationFrame(function () { t.style.opacity = '1'; });
      setTimeout(function () { t.style.opacity = '0'; setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 250); }, 1200);
    }
    bCopy.addEventListener('click', function () {
      var s = text();
      function fb() {
        var ta = document.createElement('textarea'); ta.value = s; ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); toast('已复制，粘贴给我'); } catch (e) { toast('复制失败，请截图'); }
        document.body.removeChild(ta);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(function () { toast('已复制，粘贴给我'); }, fb); else fb();
    });
    bRef.addEventListener('click', render);
    bClose.addEventListener('click', function () {
      if (box.parentNode) box.parentNode.removeChild(box);
      if (st.parentNode) st.parentNode.removeChild(st);
      window.removeEventListener('resize', render);
      if (window.visualViewport) visualViewport.removeEventListener('resize', render);
    });
    window.addEventListener('resize', render);
    window.addEventListener('orientationchange', function () { setTimeout(render, 220); });
    if (window.visualViewport) visualViewport.addEventListener('resize', render);
    render();
  })();

  // ---------- 今天页（2026-11-13，只增加，不改主页） ----------
  var tpage = $('tpage'), btnToday = $('btnToday'), tpageTimer = null;
  // 今天页数据缓存：再次点开先画上次的数据，后台静默刷新——不再闪「加载中…」
  var tSumCache = null, tGapCache = null, tEventCache = null;
  var tFourCache = null; // P5-B 首页四问缓存

  function tFmtMin(m) {
    var mm = Math.max(0, Math.round(Number(m) || 0));
    var h = Math.floor(mm / 60), r = mm % 60;
    return h + 'h' + (r ? r + 'm' : '');
  }
  // 给人看的日期：今年写「11月16日」，往年带年份。
  function tCnDate(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    var md = Number(m[2]) + '月' + Number(m[3]) + '日';
    var nowY = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 4);
    return m[1] === nowY ? md : m[1] + '年' + md;
  }
  function tBaseName(p) {
    var v = String(p || '').split(/[\\/]/).pop();
    return v.replace(/\.md$/i, '');
  }
  function tCountTodos() {
    var n = 0;
    Array.prototype.forEach.call($('ttodoList').querySelectorAll('.todo'), function (x) {
      if (!x.classList.contains('hide')) n++;
    });
    $('ttodoBadge').textContent = String(n);
  }
  function tToast(text, undoId) {
    var t = $('ltoast');
    t.textContent = '';
    var s = document.createElement('span');
    s.textContent = text;
    t.appendChild(s);
    if (undoId) {
      var u = document.createElement('button');
      u.type = 'button'; u.className = 'undo-btn'; u.textContent = '撤销';
      u.onclick = function () {
        kit('reminders/undo', { method: 'POST', body: JSON.stringify({ id: undoId }) })
          .then(function () { t.classList.remove('on'); tLoad(); })
          .catch(function () { setConn('撤销失败，稍后再试'); });
      };
      t.appendChild(u);
    }
    t.classList.add('on');
    clearTimeout(tpageTimer);
    tpageTimer = setTimeout(function () { t.classList.remove('on'); }, 5000);
  }
  function tShow(open) {
    if (open && !activeKey) {
      setConn('未连接，请先输入访问密钥');
      openDrawer(setDrawer);
      return;
    }
    if (open) closeDrawers();
    if (open) { try { if (typeof arcCloseFn === 'function') arcCloseFn(); } catch (e) {} }
    // 圆形展开：以「今天」按钮为圆心，clip-path circle 展开/收回（替换原来的右侧滑入）
    var br = btnToday.getBoundingClientRect();
    var cx = Math.round(br.left + br.width / 2), cy = Math.round(br.top + br.height / 2);
    var W = window.innerWidth, H = window.innerHeight;
    var R = Math.ceil(Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy))) + 4;
    // 起点半径＝今天钮自身半径：页面从按钮圆盘里长出来（收回时缩回按钮），Telegram 式
    var r0 = Math.max(8, Math.round(Math.max(br.width, br.height) / 2));
    var at = ' at ' + cx + 'px ' + cy + 'px)';
    if (open) {
      tpage.style.transition = 'none';
      tpage.style.clipPath = 'circle(' + r0 + 'px' + at;
      tpage.classList.add('on');
      void tpage.offsetWidth;
      tpage.style.transition = '';
      tpage.style.clipPath = 'circle(' + R + 'px' + at;
      try {
        var rp = $('tRipple');
        if (rp) {
          rp.style.setProperty('--rx', cx + 'px'); rp.style.setProperty('--ry', cy + 'px');
          rp.style.setProperty('--rr', r0 + 'px');
          rp.classList.add('run');
          void rp.offsetWidth;
          rp.style.setProperty('--rr', R + 'px');
          clearTimeout(rp._t); rp._t = setTimeout(function () { rp.classList.remove('run'); }, 560);
        }
      } catch (e) {}
    } else {
      tpage.style.transition = '';
      tpage.style.clipPath = 'circle(' + r0 + 'px' + at;
      tpage.classList.remove('on');
      try { var rp2 = $('tRipple'); if (rp2) { rp2.classList.remove('run'); rp2.style.setProperty('--rr', '0px'); } } catch (e) {}
    }
    tpage.setAttribute('aria-hidden', open ? 'false' : 'true');
    document.body.classList.toggle('today-open', !!open);
    btnToday.classList.toggle('on', !!open);
    if (open) tLoad();
  }
  // fresh=true：刚做过动作、当前画面已是最新，不要先用旧缓存覆盖。
  function tLoad(fresh) {
    if (!activeKey) return;
    var hbtn = document.getElementById("tHealthUpload");
    if (hbtn) hbtn.hidden = false;
    if (!fresh && tSumCache) tRender(tSumCache);
    else if (!fresh) {
      $('thealthStats').textContent = '加载中…';
      $('thealthAnalysis').textContent = '';
    }
    kit('today/summary').then(function (d) {
      tSumCache = d;
      tRender(d);
    }).catch(function (e) {
      if (tSumCache) return; // 有上次的数据就保持，不闪「读取失败」
      $('thealthStats').textContent = '读取失败，稍后再试。';
      $('thealthAnalysis').textContent = (e && e.message) || '';
    });
    tLoadGaps();
    tLoadInterview();
    tLoadEvents();
    tLoadSyn();
    tLoadFour();
    tLoadDec();
    tLoadSys();
    tLoadPh();
    rvLoad();
    tLoadDigest();
  }
  // ---------- P5-B 首页四问：一句结论 + 点击滚到对应板块并展开 ----------
  function tLoadFour() {
    if (tFourCache) { tPaintFour(tFourCache); return; }
    kit('home/four').then(function (d) {
      if (!d || !d.ok || !d.items || !d.items.length) return;
      tFourCache = d;
      tPaintFour(d);
    }).catch(function () { /* 四问读不到：板块保持空，不影响其它加载 */ });
  }
  function tPaintFour(d) {
    var box = $('tfourList');
    if (!box) return;
    box.textContent = '';
    (d.items || []).forEach(function (it) {
      var row = el('button', 'tfour-row'); row.type = 'button';
      row.appendChild(el('span', 'tfour-q', it.q || ''));
      row.appendChild(el('span', 'tfour-a', String(it.a || '')));
      row.onclick = function () {
        var anchor = it.anchor && $(it.anchor);
        if (!anchor) return;
        // 板块还没加载出来时（hidden）先显形再滚动，避免点了跳空
        if (anchor.hidden) anchor.hidden = false;
        anchor.classList.add('open');
        var tog = anchor.querySelector('button[id$="Toggle"]');
        if (tog) tog.setAttribute('aria-expanded', 'true');
        anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      box.appendChild(row);
    });
    var meta = $('tfourMeta');
    if (meta && d.day) meta.textContent = d.day.slice(5);
  }
  // ---------- P4 决策档案：到期复盘 + 最近记录 + AI 提议待拍板 ----------
  // Owner 2026-11-24：板块常显（不再"没内容就藏"）——提议/到期/在跟全空时
  // 也留一块「等你做决定时会自动出现在这」的说明，四问③的锚点才不会跳空。
  function tLoadDec() {
    var sec = $('tdecSec');
    if (!sec) return;
    sec.hidden = false;
    Promise.all([
      kit('decisions/due').catch(function () { return null; }),
      kit('decisions/list').catch(function () { return null; }),
      kit('decisions/proposals').catch(function () { return null; })
    ]).then(function (res) {
      var due = (res[0] && res[0].due) || [];
      var all = (res[1] && res[1].decisions) || [];
      var props = (res[2] && res[2].proposals) || [];
      var open = all.filter(function (d) { return d.status === 'confirmed' || d.status === 'tracking'; });
      var list = due.slice(0, 3);
      open.forEach(function (d) { if (list.length < 4 && !list.some(function (x) { return x.decision_id === d.decision_id; })) list.push(d); });
      var metaBits = [];
      if (props.length) metaBits.push(props.length + ' 条提议待拍板');
      if (due.length) metaBits.push(due.length + ' 个到复盘');
      else if (list.length) metaBits.push(list.length + ' 条在跟');
      $('tdecMeta').textContent = metaBits.join(' · ');
      var box = $('tdecList'); box.textContent = '';
      // 提议区：不受访谈日锁/冷却影响，每天可见，直到人拍板（记档 or 不用记）。
      props.forEach(function (p) {
        var row = el('div', 'gap');
        row.appendChild(el('div', 'gap-kind', 'AI 提议 · 待你拍板'));
        row.appendChild(el('div', 'gap-q', String(p.problem || '').slice(0, 120)));
        if (p.chosen_option) row.appendChild(el('div', 'gap-a', '你当时选的是：' + p.chosen_option));
        var acts = el('div', 'gap-actions');
        var keep = el('button', 'mini-btn on', '记进决策档案'); keep.type = 'button';
        keep.onclick = function () {
          keep.disabled = true;
          post('decisions/accept', { gap_id: p.gap_id }).then(function (r) {
            if (r && r.ok) { setConn('已记进决策档案（草稿），想清楚了再点确认'); tLoadDec(); }
            else { keep.disabled = false; setConn((r && (r.message || r.code)) || '没记上，再试一次'); }
          }).catch(function () { keep.disabled = false; setConn('没记上，稍后再试'); });
        };
        var no = el('button', 'mini-btn', '不用记'); no.type = 'button';
        no.onclick = function () {
          no.disabled = true;
          post('interview/decide', { id: p.gap_id, action: 'dismiss' }).then(function (r) {
            if (r && r.ok) { setConn('好，这条不记了'); tLoadDec(); }
            else { no.disabled = false; setConn('没处理，稍后再试'); }
          }).catch(function () { no.disabled = false; setConn('没处理，稍后再试'); });
        };
        acts.appendChild(keep); acts.appendChild(no);
        row.appendChild(acts);
        box.appendChild(row);
      });
      var SRC = { draft: '草稿', confirmed: '已确认', tracking: '跟踪中', reviewed: '已复盘', completed: '已完成', abandoned: '已放弃', changed: '已变更', unresolved: '悬而未决' };
      list.forEach(function (d) {
        var row = el('div', 'gap');
        row.appendChild(el('div', 'gap-kind', (SRC[d.status] || d.status) + (d.review_at ? (' · 复盘 ' + String(d.review_at).slice(5)) : '')));
        row.appendChild(el('div', 'gap-q', String(d.problem || '').slice(0, 120)));
        if (d.chosen_option) row.appendChild(el('div', 'gap-a', '当时选的是：' + d.chosen_option));
        if (d.expected_outcome) row.appendChild(el('div', 'gap-a', '当时预期：' + String(d.expected_outcome).slice(0, 80)));
        var acts = el('div', 'gap-actions');
        var rv = el('button', 'mini-btn on', '复盘'); rv.type = 'button';
        rv.onclick = function () { openDecisionReview(d); };
        var cf = el('button', 'mini-btn', '确认'); cf.type = 'button';
        cf.onclick = function () {
          post('decisions/confirm', { decision_id: d.decision_id }).then(function (r) {
            if (r && r.ok) { setConn('已确认这条决策'); tLoadDec(); }
            else setConn('还差一步：' + ((r && (r.message || r.code)) || '没选选项'));
          }).catch(function () { setConn('没确认上，稍后再试'); });
        };
        if (d.status === 'draft') acts.appendChild(cf);
        acts.appendChild(rv);
        row.appendChild(acts);
        box.appendChild(row);
      });
      if (!props.length && !list.length) {
        box.appendChild(el('div', 'gap-a', '这里放你的决策档案：AI 发现你在做决定时会先在这等你拍板；记下来的决策到日子会提醒你复盘。现在没有待办，是好事。'));
      }
    }).catch(function () {
      var box2 = $('tdecList');
      if (box2) { box2.textContent = ''; box2.appendChild(el('div', 'gap-a', '决策档案暂时读不到（不影响其它板块）')); }
    });
  }
  // 复盘表单：六问只是提示文案，真正必填的是"实际结果 + 四选一判定"。
  // user_reflection 由本人填，AI 不代写（P4 红线）。
  function openDecisionReview(d) {
    var body = window.prompt('实际结果发生了什么？（只说事实，一句话也行）', '');
    if (body == null) return;
    var actual = String(body).trim();
    if (!actual) { setConn('实际结果得写一句，复盘才有意义'); return; }
    var pick = window.prompt('跟当时预期比：\n1 = 比预期好\n2 = 符合预期\n3 = 比预期差\n4 = 现在还不好说', '2');
    if (pick == null) return;
    var map = { '1': 'better_than_expected', '2': 'as_expected', '3': 'worse_than_expected', '4': 'too_early_to_tell' };
    var rating = map[String(pick).trim()];
    if (!rating) { setConn('判定要选 1-4 其中一个'); return; }
    var refl = window.prompt('如果重来一次、信息不变，你还会这样选吗？为什么？（你的原话，可以直接跳过）', '');
    post('decisions/review', {
      decision_id: d.decision_id, actual: actual, outcome_rating: rating,
      user_reflection: (refl == null ? '' : String(refl).trim()) || undefined
    }).then(function (r) {
      if (r && r.ok) { setConn('复盘记下了。' + (r.needs_cognition_confirm ? '里面那条「认知更新」还等你确认才算数。' : '')); tLoadDec(); }
      else setConn((r && (r.message || r.code)) || '没记上，稍后再试');
    }).catch(function () { setConn('没记上，稍后再试'); });
  }
  // ---------- 系统健康（2026-11-21 重构）：三格数字一眼看完，细节才折叠 ----------
  function tLoadSys() {
    var sec = document.getElementById('tsysSec');
    if (!sec) return;
    kit('system-health').then(function (d) {
      if (!d || !d.ok) { sec.hidden = true; return; }
      var spend = d.spend || {};
      var persons = d.archive && d.archive.persons;
      var pending = ((d.pending && d.pending.cards) || 0) + ((d.pending && d.pending.proposals) || 0);
      var metrics = [
        { n: spend.ran ? String(spend.calls || 0) : '—', l: '免费额度', s: spend.ran && spend.calls > 0 ? 'good' : 'warn' },
        { n: (persons === null || persons === undefined) ? '—' : String(persons), l: '人物层', s: persons > 0 ? 'good' : 'bad' },
        { n: String(pending), l: '待拍板', s: pending > 0 ? 'warn' : 'good' }
      ];
      var box = document.getElementById('tsysMetrics');
      if (box) {
        box.textContent = '';
        metrics.forEach(function (m) {
          var c = el('div', 'hm-metric ' + m.s);
          c.appendChild(el('div', 'hm-num', m.n));
          c.appendChild(el('div', 'hm-label', m.l));
          box.appendChild(c);
        });
      }
      var meta = document.getElementById('tsysMeta');
      if (meta) meta.textContent = spend.ran ? ('花 ' + (spend.calls || 0) + ' 次') : '未跑';
      // 只留最有信息量的两句，长段落在小屏上等于没显示
      var lb = document.getElementById('tsysLines');
      if (lb) {
        lb.textContent = '';
        (d.lines || []).slice(0, 2).forEach(function (x) {
          lb.appendChild(el('div', 'sys-hl', String(x).slice(0, 90)));
        });
      }
      var jobs = document.getElementById('tsysJobs');
      if (jobs) {
        jobs.textContent = '';
        (d.jobs || []).forEach(function (j) {
          if (!j.calls && !j.rows) return;
          var row = el('div', 'sys-job');
          row.appendChild(el('span', '', j.job));
          row.appendChild(el('b', '', (j.calls || 0) + ' 次 / ' + (j.rows || 0) + ' 条'));
          jobs.appendChild(row);
        });
        // 年份冲突只列主题和年份；原文裁剪到 50 字，避免小屏被长段落顶掉
        (d.conflicts || []).filter(function (c) { return c.severity === 'high'; }).slice(0, 2).forEach(function (c) {
          var hd = el('div', 'sys-job');
          hd.appendChild(el('span', '', '⚑ ' + String(c.topic || '').slice(0, 20) + ' · 年份冲突'));
          hd.appendChild(el('b', '', (c.years || []).join(' / ')));
          jobs.appendChild(hd);
          (c.evidence || []).slice(0, 1).forEach(function (e) {
            jobs.appendChild(el('div', 'sys-hl', '　' + String(e.title || '').slice(0, 30) + '：' + String(e.quote || '').slice(0, 50)));
          });
        });
      }
      sec.hidden = false;
    }).catch(function () { sec.hidden = true; });
    var toggle = document.getElementById('tsysToggle');
    if (toggle) toggle.addEventListener('click', function () {
      var open = sec.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  // ---------- 健康建议（2026-11-21 合并）：数字 + 结论 + 一件值得调整的事，同一张卡 ----------
  function tLoadPh() {
    var focus = document.getElementById('hFocus');
    if (!focus) return;
    kit('personal-health').then(function (d) {
      if (!d || !d.ok || !d.focus) { focus.hidden = true; loadHealthReport(); return; }
      var f = d.focus;
      focus.textContent = '';
      focus.className = 'ph-focus ' + String(f.level || '');
      focus.hidden = false;
      focus.appendChild(el('div', 'ph-title', String(f.title || '')));
      if (f.why) focus.appendChild(el('div', 'ph-why', String(f.why)));
      if (f.action) focus.appendChild(el('div', 'ph-action', '→ ' + String(f.action)));
      var more = document.getElementById('hMore');
      if (more) {
        var old = document.getElementById('hAdviceRows');
        if (old && old.parentNode) old.parentNode.removeChild(old);
        var rows = el('div', '');
        rows.id = 'hAdviceRows';
        (d.alternatives || []).forEach(function (a) {
          var r = el('div', 'ph-more-row');
          r.appendChild(el('b', '', String(a.title || '')));
          r.appendChild(el('span', '', String(a.why || '')));
          rows.appendChild(r);
        });
        if (d.insight && d.insight.summary) {
          var r2 = el('div', 'ph-more-row');
          r2.appendChild(el('b', '', '健康分析 · ' + String(d.insight.date || '').slice(5)));
          r2.appendChild(el('span', '', String(d.insight.summary).slice(0, 110)));
          rows.appendChild(r2);
        }
        more.appendChild(rows);
      }
      loadHealthReport();
    }).catch(function () { focus.hidden = true; loadHealthReport(); });
  }
  var hMoreToggle = document.getElementById('hMoreToggle');
  if (hMoreToggle) hMoreToggle.addEventListener('click', function () {
    var sec = document.getElementById('thealthSec');
    if (!sec) return;
    var open = sec.classList.toggle('open');
    hMoreToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) loadHealthReport();
  });
  var hAnalyzeBtn = document.getElementById('hAnalyze');
  if (hAnalyzeBtn) hAnalyzeBtn.addEventListener('click', function () { analyzeHealth(); });
  // ---------- 今天页「综合」（2026-11-20）：读前一晚生成的多维综合，最多三条 ----------
  function tLoadSyn() {
    var sec = document.getElementById('tsynSec');
    if (!sec) return;
    kit('life/synthesis').then(function (d) {
      var pts = (d && d.points) || [];
      if (!d || !d.ok || !pts.length) { sec.hidden = true; return; }
      sec.hidden = false;
      var meta = document.getElementById('tsynMeta');
      if (meta) {
        var day = String(d.day || '');
        meta.textContent = day ? day.slice(5) + ' 晚' : '';
      }
      var box = document.getElementById('tsynPoints');
      if (!box) return;
      box.textContent = '';
      pts.slice(0, 3).forEach(function (t) {
        var row = el('div', 'tsyn-p', String(t || '').slice(0, 160));
        box.appendChild(row);
      });
    }).catch(function () { sec.hidden = true; });
  }
  // ---------- 今天页简报（2026-11-19）：读 /m/api/digest/today，按源分组渲染 ----------
  function tPaintDigest(d) {
    var sec = $('tdigestSec'), box = $('tdigestList'), meta = $('tdigestMeta'), empty = $('tdigestEmpty');
    if (!sec || !box) return;
    var sections = (d && d.sections) || [];
    var total = sections.reduce(function (n, s) { return n + ((s.items || []).length); }, 0);
    sec.hidden = total === 0;
    if (empty) empty.hidden = total > 0;
    if (meta) meta.textContent = total ? ('今日 ' + total + ' 条') : '';
    box.textContent = '';
    sections.forEach(function (s) {
      if (!s.items || !s.items.length) return;
      box.appendChild(el('div', 'digest-src', String(s.source)));
      s.items.slice(0, 6).forEach(function (it) { box.appendChild(digestRow(it)); });
      if (s.items.length > 6) {
        var more = el('button', 'tmore', '还有 ' + (s.items.length - 6) + ' 条 ›');
        more.type = 'button';
        more.onclick = openDigestPage;
        box.appendChild(more);
      }
    });
  }
  function digestRow(it) {
    var row = el('div', 'digest-item');
    var bits = [it.time, it.tag || it.category, it.author].filter(Boolean).join(' · ');
    if (bits) row.appendChild(el('div', 'digest-meta', bits));
    var a = el('a', 'digest-title', String(it.title || ''));
    if (it.url) { a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    row.appendChild(a);
    if (it.brief) row.appendChild(el('div', 'digest-brief', String(it.brief).slice(0, 140)));
    return row;
  }
  function openDigestPage() {
    try { window.open('/m/digest?key=' + encodeURIComponent(activeKey), '_blank'); } catch (e) {}
  }
  function tLoadDigest() {
    if (!activeKey) return;
    api('/m/api/digest/today').then(function (d) { tPaintDigest(d); })
      .catch(function () { /* 简报读不到不影响今天页 */ });
  }
  var tdOpenBtn = $('tdigestOpen');
  if (tdOpenBtn) tdOpenBtn.addEventListener('click', openDigestPage);
  function tPaintGaps(d) {
    var sec = $('tgapSec'), box = $('tgapList'), meta = $('tgapMeta');
    if (!sec || !box) return;
    var gs = (d && d.gaps) || [];
    box.textContent = '';
    sec.hidden = gs.length === 0;
    if (meta) meta.textContent = gs.length ? ('共 ' + gs.length + ' 件') : '';
    gs.slice(0, 6).forEach(function (g) { box.appendChild(buildGap(g)); });
  }
  // P3 主动访谈（2026-11-23）：每次只展示**一个**问题（后端 interviewNext 已按
  // priority=信息价值×缺口重要性×可回答性×当前相关性 选好、每天最多 1 问）。
  // 回答走 interview/answer——先把原话记一笔（commitRecord via=访谈），AI 绝不代答。
  // 卡片渲染成功后向后端打点 interview/shown（fire-and-forget，失败不影响使用）。
  var tintCache = null;
  function tPaintInterview(d) {
    var sec = $('tintSec'), box = $('tintList'), meta = $('tintMeta');
    if (!sec || !box) return;
    box.textContent = '';
    var q = d && d.question;
    sec.hidden = !q;
    if (!q) { if (meta) meta.textContent = ''; return; }
    var SRC = { timeline: '时间线', event: '事件', relation: '人物关系', decision: '决策', cognition: '认知', goal: '目标' };
    if (meta) meta.textContent = SRC[q.source] || '想问你';
    var row = el('div', 'gap');
    row.appendChild(el('div', 'gap-kind', '想问你 · ' + (SRC[q.source] || '补一档')));
    row.appendChild(el('div', 'gap-q', String(q.question || '').slice(0, 200)));
    var inp = el('input', 'gap-a');
    inp.type = 'text';
    inp.placeholder = '随口一句就行，记的是你的原话…';
    var acts = el('div', 'gap-actions');
    var send = el('button', 'mini-btn on', '就这个答案'); send.type = 'button';
    function answer() {
      var v = String(inp.value || '').trim();
      if (!v) { setConn('先写一句再记。'); return; }
      send.disabled = true;
      post('interview/answer', { id: q.id, text: v }).then(function (r) {
        if (r && r.ok) { tintCache = null; if (sec) sec.hidden = true; if (box) box.textContent = ''; setConn('已记下原话，谢谢你回答'); }
        else { send.disabled = false; setConn((r && (r.message || r.code)) || '这条没记上，再试一次'); }
      }).catch(function () { send.disabled = false; setConn('这条没记上，稍后再试'); });
    }
    send.onclick = answer;
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); answer(); } });
    var skip = el('button', 'mini-btn', '这次先跳过'); skip.type = 'button';
    skip.onclick = function () {
      post('interview/decide', { id: q.id, action: 'skip' }).then(function () {
        tintCache = null; if (sec) sec.hidden = true;
      }).catch(function () { setConn('没跳过，稍后再试'); });
    };
    var more = el('button', 'mini-btn', '不想被问'); more.type = 'button';
    more.onclick = function () {
      post('interview/decide', { id: q.id, action: 'dismiss' }).then(function () {
        tintCache = null; if (sec) sec.hidden = true; setConn('好，这件事不再问');
      }).catch(function () { setConn('没处理，稍后再试'); });
    };
    // P4 红线：AI 提议的决策必须由人点「记进决策档案」才成 draft 卡——按钮只出现在提案题上。
    var isProp = q.source === 'decision' && String(q.hint || '').indexOf('decision_proposal') === 0;
    if (isProp) {
      var keep = el('button', 'mini-btn on', '记进决策档案'); keep.type = 'button';
      keep.onclick = function () {
        keep.disabled = true;
        post('decisions/accept', { gap_id: q.id }).then(function (r) {
          if (r && r.ok) { tintCache = null; if (sec) sec.hidden = true; if (box) box.textContent = ''; setConn('已记进决策档案（草稿），想清楚了再点确认'); }
          else { keep.disabled = false; setConn((r && (r.message || r.code)) || '没记上，再试一次'); }
        }).catch(function () { keep.disabled = false; setConn('没记上，稍后再试'); });
      };
      acts.appendChild(keep);
    }
    acts.appendChild(send); acts.appendChild(skip); acts.appendChild(more);
    row.appendChild(inp); row.appendChild(acts);
    box.appendChild(row);
    try { post('interview/shown', { id: q.id }).catch(function () {}); } catch {}
  }
  function tLoadInterview() {
    if (tintCache) tPaintInterview(tintCache);
    kit('interview/next').then(function (d) {
      if (d && d.question) { tintCache = d; tPaintInterview(d); }
      else { tintCache = null; var sec = $('tintSec'); if (sec) sec.hidden = true; }
    }).catch(function () { /* 访谈读不到不影响今天页 */ });
  }
  // 「想问你几件事」：系统从时间线缺口、以及你以前随口说要做的里挑出来的问题。
  // 回答一句就走统一写入口记一笔（缺口=往事，追问=当下），不必离开这一页。
  function tLoadGaps() {
    if (tGapCache) tPaintGaps(tGapCache);
    kit('gaps').then(function (d) {
      tGapCache = d;
      tPaintGaps(d);
    }).catch(function () { /* 缺口读不到不影响今天页 */ });
  }
  function buildGap(g) {
    var row = el('div', 'gap');
    row.appendChild(el('div', 'gap-kind', g.kind === 'followup' ? '后来做了吗' : '时间线'));
    row.appendChild(el('div', 'gap-q', String(g.question || '').slice(0, 160)));
    var inp = el('input', 'gap-a');
    inp.type = 'text';
    inp.placeholder = g.kind === 'followup' ? '一句话回我后来怎么样了…' : '补一句那段时间的事…';
    var acts = el('div', 'gap-actions');
    var send = el('button', 'mini-btn on', '记下'); send.type = 'button';
    function answer() {
      var v = String(inp.value || '').trim();
      if (!v) { setConn('先写一句再记。'); return; }
      send.disabled = true;
      post('gaps/answer', { id: g.id, text: v }).then(function (r) {
        if (r && r.ok) {
          if (row.parentNode) row.parentNode.removeChild(row);
          setConn(r.message || '已记下');
        } else {
          send.disabled = false;
          setConn((r && r.message) || '这条没记上，再试一次');
        }
      }).catch(function () { send.disabled = false; setConn('这条没记上，稍后再试'); });
    }
    send.onclick = answer;
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); answer(); } });
    var skip = el('button', 'mini-btn', '不用问'); skip.type = 'button';
    skip.onclick = function () {
      post('gaps/dismiss', { id: g.id }).then(function () {
        if (row.parentNode) row.parentNode.removeChild(row);
      }).catch(function () { setConn('这条没跳过，稍后再试'); });
    };
    acts.appendChild(send); acts.appendChild(skip);
    row.appendChild(inp); row.appendChild(acts);
    return row;
  }
  // 「确认事件」：各源汇入事件主干（lifeos_event）的 draft，逐条确认/不对；确认后才算数。
  function tPaintEvents(d) {
    var sec = $('teventSec'), box = $('teventList'), meta = $('teventMeta');
    if (!sec || !box) return;
    var evs = (d && d.events) || [];
    box.textContent = '';
    sec.hidden = evs.length === 0;
    if (meta) meta.textContent = evs.length ? ('共 ' + evs.length + ' 条') : '';
    evs.slice(0, 6).forEach(function (e) { box.appendChild(buildEvent(e)); });
  }
  function tLoadEvents() {
    if (tEventCache) tPaintEvents(tEventCache);
    kit('events?status=draft').then(function (d) {
      tEventCache = d;
      tPaintEvents(d);
    }).catch(function () {});
  }
  function evDateText(e) {
    var d = String(e.date || '').slice(0, 10);
    var approx = e.date_precision && e.date_precision !== 'day';
    if (approx && e.date_text_original) return String(e.date_text_original).slice(0, 20);
    return d || '年份待补';
  }
  function buildEvent(e) {
    var row = el('div', 'ev-row');
    row.appendChild(el('div', 'ev-d', evDateText(e)));
    row.appendChild(el('div', 'ev-t', String(e.summary || e.title || '').slice(0, 80)));
    row.appendChild(el('div', 'ev-chev', '›'));
    row.onclick = function () { openEventDetail(e); };
    return row;
  }
  var evCurrent = null;
  function evPrecLabel(p) { return { day: '精确到日', month: '精确到月', year: '精确到年', approx: '大致年份', unknown: '日期待核' }[p] || ''; }
  function evGrade(g) { return { A: '强证据', B: '中证据', C: '单源' }[g] || ''; }
  function evNoteBody(e) {
    var n = String(e.notes || '').replace(/\s+/g, ' ').replace(/\*\*/g, '').trim();
    var sum = String(e.summary || '').replace(/…$/, '').trim();
    if (sum && n.indexOf(sum) === 0) n = n.slice(sum.length).replace(/^([，,、。；;：: 　…]+)/, '');
    return n;
  }
  function openEventDetail(e) {
    evCurrent = e;
    var dEl = $('evDate'); if (!dEl) return;
    dEl.textContent = evDateText(e);
    $('evPrec').textContent = evPrecLabel(e.date_precision);
    $('evSummary').textContent = String(e.summary || e.title || '');
    $('evNote').textContent = evNoteBody(e);
    var evi = $('evEvi'); evi.textContent = '';
    var srcs = e.sources || [];
    if (srcs.length) {
      evi.appendChild(el('div', 'ev-evi-h', '证据来源'));
      srcs.forEach(function (s) {
        var line = el('div', 'ev-src');
        if (s.cat) { line.appendChild(el('span', 'sc', s.cat)); line.appendChild(el('span', 'sd', '·')); }
        line.appendChild(el('span', null, String(s.rest || '')));
        evi.appendChild(line);
      });
    }
    var tags = $('evTags'); tags.textContent = '';
    var add = function (txt) { if (txt) tags.appendChild(el('span', 'ev-tag', txt)); };
    add(e.category);
    var sm = String(e.life_stage || '').match(/^(阶段\d|照片)/);
    add(sm ? sm[0] : '');
    add(evGrade(e.source_grade));
    if (e.sensitive) add('敏感');
    var modal = $('eventModal');
    // 原生 <dialog>：showModal 自带焦点陷阱与顶层渲染；老浏览器退回 class 控制
    if (modal && typeof modal.showModal === 'function') modal.showModal();
    else if (modal) { modal.classList.add('on'); modal.setAttribute('aria-hidden', 'false'); }
  }
  function closeEventDetail() {
    var modal = $('eventModal');
    if (modal) {
      if (typeof modal.close === 'function' && modal.open) modal.close();
      modal.classList.remove('on'); modal.setAttribute('aria-hidden', 'true');
    }
    evDelReset();
    evCurrent = null;
  }
  // 删除不可恢复（status=archived，界面上回不来）：第一次点只把按钮变成「确定删除？」，
  // 4 秒内再点一次才真删。不用系统 confirm，样式跟弹窗一致。
  var evDelTimer = null;
  function evDelReset() {
    var b = $('evDel'); if (!b) return;
    b.classList.remove('armed'); b.textContent = '删除这条';
    if (evDelTimer) { clearTimeout(evDelTimer); evDelTimer = null; }
  }
  function armDeleteEvent() {
    var b = $('evDel'); if (!b) return;
    if (b.classList.contains('armed')) { evDelReset(); decideEvent('delete'); return; }
    b.classList.add('armed'); b.textContent = '确定删除？';
    evDelTimer = setTimeout(evDelReset, 4000);
  }
  function decideEvent(action) {
    var e = evCurrent;
    if (!e) return;
    post('events/decide', { event_id: e.event_id, action: action }).then(function (r) {
      if (r && r.ok) {
        closeEventDetail();
        tEventCache = null;
        tLoadEvents();
        setConn(action === 'confirm' ? '已确认这条事件' : '已删除这条事件');
      } else { setConn('操作失败'); }
    }).catch(function () { setConn('操作失败，稍后再试'); });
  }
  (function bindEventModal() {
    var m = $('eventModal'); if (!m) return;
    var c = $('eventModalClose'); if (c) c.onclick = closeEventDetail;
    var y = $('evConfirm'); if (y) y.onclick = function () { decideEvent('confirm'); };
    var d = $('evDel'); if (d) d.onclick = function () { armDeleteEvent(); };
    m.addEventListener('click', function (ev) { if (ev.target === m) closeEventDetail(); });
    // Esc 或原生关闭时 dialog 自己收，这里只补状态复位（不留半按的删除键）
    m.addEventListener('close', function () { evDelReset(); evCurrent = null; });
  })();
  function tComplete(item, row) {
    kit('reminders/done', { method: 'POST', body: JSON.stringify({ id: item.id }) })
      .then(function (r) {
        if (!r || !r.ok) { setConn('待办没完成，稍后再试'); return; }
        row.classList.add('done');
        setTimeout(function () {
          row.classList.add('hide');
          tCountTodos();
          tToast('已完成', item.id);
        }, 120);
      })
      .catch(function () { setConn('待办没完成，稍后再试'); });
  }
  function tDecideCard(id, action, row, edit) {
    post('cards', { id: id, action: action, edit: edit || '' })
      .then(function (r) {
        if (r && r.message) setConn(r.message);
        if (row && row.parentNode) row.parentNode.removeChild(row);
        var n = Math.max(0, Number($('tcardBadge').textContent || 0) - 1);
        $('tcardBadge').textContent = String(n);
        if (r && r.recorded) tLoad(true);
      })
      .catch(function (e) { setConn('操作失败：' + ((e && e.message) || '稍后再试')); });
  }
  function tRender(d) {
    d = d || {};
    var h = d.health || {};
    var date = String(d.date || '');
    $('tquote').textContent = (d.quote && d.quote.text) || '';
    var stats = [];
    stats.push(h.sleep_min != null ? '昨晚 ' + tFmtMin(h.sleep_min) : '昨晚未同步');
    stats.push(h.steps != null ? '昨天 ' + String(Number(h.steps)) + ' 步' : '昨天步数未同步');
    stats.push(h.resting_hr != null ? '静息 ' + Math.round(h.resting_hr) : '静息未同步');
    $('thealthStats').textContent = stats.join(' · ');
    $('thealthMeta').textContent = h.as_of || '';
    var hbtnRender = document.getElementById('tHealthUpload');
    var sync = d.health_sync || {};
    if (hbtnRender) hbtnRender.hidden = !!sync.today_synced;
    var a = $('thealthAnalysis');
    a.textContent = '';
    if (h.ok) {
      var tier = h.tier === 'good' ? 'good' : h.tier === 'mid' ? 'mid' : h.tier === 'low' ? 'low' : 'plain';
      a.appendChild(el('span', 'ttier ' + tier, '● ' + (h.label || '数据不全')));
      a.appendChild(document.createTextNode(' ' + (h.analysis || '')));
    } else {
      a.appendChild(el('span', 'ttier plain', '● 读取失败'));
      a.appendChild(document.createTextNode(' 健康数据暂时读不到，稍后再试。'));
    }

    var obs = d.state && d.state.content ? String(d.state.content) : '';
    var stline = $('tstate');
    stline.hidden = !obs;
    stline.textContent = obs ? ('今天记了：' + obs.slice(0, 80)) : '';

    var list = d.todos || [];
    var total = Number(d.todo_total || list.length);
    $('ttodoBadge').textContent = String(total);
    var box = $('ttodoList');
    box.textContent = '';
    list.forEach(function (it, idx) {
      var row = el('div', 'todo' + (idx >= 3 ? ' extra' : ''));
      if (idx >= 3) row.hidden = true;
      var b = el('button', 'tcheck');
      b.type = 'button';
      b.setAttribute('aria-label', '完成');
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
      var body = el('div', 'tbody');
      body.appendChild(el('div', 'ttext', it.title || '待办'));
      body.appendChild(el('div', 'twhen', it.due_time ? '今天 ' + it.due_time : '今天'));
      row.appendChild(b);
      row.appendChild(body);
      box.appendChild(row);
      b.onclick = function () { tComplete(it, row); };
    });
    $('ttodoEmpty').hidden = list.length > 0;
    var more = $('ttodoMore');
    var extras = Math.max(0, list.length - 3);
    more.hidden = extras <= 0;
    more.setAttribute('data-open', '0');
    more.textContent = extras > 0 ? ('还有 ' + extras + ' 条 ›') : '';
    more.onclick = function () {
      var open = more.getAttribute('data-open') === '1';
      Array.prototype.forEach.call(box.querySelectorAll('.todo.extra'), function (x) { x.hidden = open; });
      more.setAttribute('data-open', open ? '0' : '1');
      more.textContent = open ? ('还有 ' + extras + ' 条 ›') : '收起 ‹';
    };

    var cards = d.cards || [];
    var cardTotal = Number(d.card_total || cards.length);
    $('tcardBadge').textContent = String(cardTotal);
    var cb = $('tcardList');
    cb.textContent = '';
    function buildTCard(c) {
      var row = el('div', 'tcard');
      // 老卡片可能还带「当下 ·」这类内部标签，展示时去掉；日期按「11月16日」显示。
      var claim = String(c.ai_claim || c.original_text || '待确认').replace(/^(当下|往事)\s*·\s*/, '').slice(0, 120);
      row.appendChild(el('div', 'tcard-q', claim));
      var src = tBaseName(c.doc_path);
      var metaTxt = '';
      if (src) {
        metaTxt = '来自 ' + src;
      } else if (c.kind === 'record_fact') {
        var cx = {};
        try { cx = JSON.parse(c.context_text || '{}'); } catch (e) {}
        var dl = tCnDate(cx.when || cx.record_date);
        metaTxt = (cx.via ? '来自' + cx.via : '来自记录') +
          (dl && claim.indexOf(dl) < 0 ? ' · ' + dl : '') + ' · 待你确认';
      } else if (c.kind === 'user_report') {
        var ud = tCnDate(String(c.created_at || '').slice(0, 10));
        metaTxt = (ud ? ud + ' · ' : '') + '你说那条回答不对';
      } else {
        metaTxt = '待确认';
      }
      row.appendChild(el('div', 'tcard-w', metaTxt));
      var aa = el('div', 'tcard-a');
      if (c.kind === 'user_report') {
        // 纠错卡：主操作是「把正确答案改掉」，不是给错答案盖章；另一个是「算了」。
        var fix = el('button', 'mini-btn on', '改答案'); fix.type = 'button';
        fix.onclick = function () {
          var v = window.prompt('那条回答正确应该怎么说？', '');
          if (v && v.trim()) tDecideCard(c.id, 'edit', row, v.trim());
        };
        var drop = el('button', 'mini-btn', '算了'); drop.type = 'button';
        drop.onclick = function () { tDecideCard(c.id, 'reject', row); };
        aa.appendChild(fix); aa.appendChild(drop);
      } else {
        var ok = el('button', 'mini-btn on', '确认'); ok.type = 'button';
        ok.onclick = function () { tDecideCard(c.id, 'accept', row); };
        var edit = el('button', 'mini-btn', '修改'); edit.type = 'button';
        edit.onclick = function () {
          var seed = String(c.original_text || c.ai_claim || '');
          var v = window.prompt('把这条事实改成什么？', seed);
          if (v && v.trim()) tDecideCard(c.id, 'edit', row, v.trim());
        };
        var no = el('button', 'mini-btn', '不是'); no.type = 'button';
        no.onclick = function () { tDecideCard(c.id, 'reject', row); };
        aa.appendChild(ok); aa.appendChild(edit); aa.appendChild(no);
      }
      row.appendChild(aa);
      return row;
    }
    cards.slice(0, 3).forEach(function (c) { cb.appendChild(buildTCard(c)); });
    $('tcardEmpty').hidden = cards.length > 0;
    var cm = $('tcardMore');
    cm.setAttribute('data-open', '0');
    if (cardTotal > 3) {
      cm.hidden = false;
      cm.textContent = '还有 ' + (cardTotal - 3) + ' 条 ›';
      cm.onclick = function () {
        var open = cm.getAttribute('data-open') === '1';
        if (open) {
          cb.textContent = '';
          cards.slice(0, 3).forEach(function (c) { cb.appendChild(buildTCard(c)); });
          cm.setAttribute('data-open', '0');
          cm.textContent = '还有 ' + (cardTotal - 3) + ' 条 ›';
          return;
        }
        kit('cards?status=pending').then(function (r) {
          var all = ((r && r.cards) || []).filter(function (c) {
            return c.kind === 'record_fact' || c.kind === 'user_report';
          });
          cb.textContent = '';
          all.forEach(function (c) { cb.appendChild(buildTCard(c)); });
          cm.setAttribute('data-open', '1');
          cm.textContent = '收起 ‹';
        }).catch(function () { setConn('待确认没加载出来，稍后再试'); });
      };
    } else {
      cm.hidden = true;
    }

    var ex = d.exercise || {};
    if (ex.ok && ex.done && (ex.items || []).length) {
      $('texerciseSec').hidden = false;
      $('texercise').textContent =
        ex.items.map(function (x) { return x.label + ' ' + x.reps; }).join(' · ');
    } else {
      $('texerciseSec').hidden = true;
    }

    var ideas = d.ideas || [];
    var ib = $('tideas');
    ib.textContent = '';
    ideas.slice(0, 3).forEach(function (it) {
      var row = el('div', 'idea');
      row.appendChild(el('div', 'itext', String(it.content || '').slice(0, 80)));
      var dtx = String(it.record_date || '').slice(5).replace('-', '/');
      row.appendChild(el('div', 'idate', dtx));
      ib.appendChild(row);
    });
    $('tideasSec').hidden = ideas.length === 0;

    var st = $('tstatus');
    st.textContent = '';
    var dot = el('i', 'dot');
    st.appendChild(dot);
    if (d.cron && d.cron.ok) {
      st.appendChild(document.createTextNode('后台 ' + bjText(d.cron.at, false) + ' 已跑 · 正常'));
    } else if (d.cron) {
      dot.className = 'dot bad';
      st.appendChild(document.createTextNode('后台最近失败 · 稍后自动重试'));
    } else {
      st.appendChild(document.createTextNode('后台还没跑过'));
    }

    var need = total > 0 || cardTotal > 0 || !!h.sleep_missing;
    var bd = btnToday.querySelector('.dot-badge');
    if (bd) bd.hidden = !need;

    // 1-2 默认只显示有数据的板块（2026-11-21）：空板块自动收起，今天页不再是「摆满空盒子的柜子」。
    // 健康/今日一句永远显示（是底座）；记录/待办/确认/妙想按数据显隐。
    function showIf(id, has) { var n = document.getElementById(id); if (n) n.hidden = !has; }
    showIf('ttodoSec', total > 0);
    showIf('tcardSec', cardTotal > 0);
    showIf('tideasSec', ideas.length > 0);
    // 记录板块由 paintRec 异步填充，隐藏逻辑放在那里（见下）。
  }

  // ---------- 回看：今天页只露三条，全部记录在弹层里按天排开 ----------
  // 记录的价值不在"记"，在"回来"。这里只读日常记录（canonical、未软删）。
  var rvCache = null;
  var reviewModal = $('reviewModal');
  function rvLoad() {
    kit('records/recent?days=30').then(function (d) {
      rvCache = d || {};
      paintRec(rvCache);
      if (reviewModal.classList.contains('on')) rvPaint(rvCache);
    }).catch(function () { /* 记录读不到不影响今天页 */ });
  }
  function recRow(it, cls) {
    var wide = cls === 'rv-item';
    var row = el('div', cls || 'rec-row');
    row.appendChild(el('div', wide ? 'rv-t' : 'rec-t', it.at || ''));
    row.appendChild(el('div', wide ? 'rv-x' : 'rec-x', String(it.text || '').replace(/\s+/g, ' ').slice(0, 800)));
    if (it.doc_id) {
      row.addEventListener('click', function () {
        closeReview();
        openDoc(it.doc_id);
      });
    }
    return row;
  }
  function paintRec(d) {
    var items = (d && d.today_items) || [];
    var meta = $('trecMeta'), box = $('trecList'), empty = $('trecEmpty');
    if (!meta || !box) return;
    var bits = [];
    if (d && d.week_count) bits.push('本周 ' + d.week_count);
    if (d && d.streak_days) bits.push('连续 ' + d.streak_days + ' 天');
    meta.textContent = bits.join(' · ');
    box.textContent = '';
    items.slice(0, 3).forEach(function (it) { box.appendChild(recRow(it)); });
    if (items.length > 3) {
      var more = el('button', 'tmore', '还有 ' + (items.length - 3) + ' 条 ›');
      more.type = 'button';
      more.onclick = openReview;
      box.appendChild(more);
    }
    empty.hidden = items.length > 0;
    // 1-2 无数据的记录板块整体收起，别让它空占一屏。
    var sec = document.getElementById('trecSec');
    if (sec) sec.hidden = items.length === 0;
  }
  function rvPaint(d) {
    var stats = $('reviewStats'), body = $('reviewBody');
    if (!stats || !body) return;
    stats.textContent = '';
    body.textContent = '';
    if (!d || !d.ok) {
      stats.textContent = '读取失败，稍后再试。';
      return;
    }
    stats.appendChild(document.createTextNode('共 '));
    stats.appendChild(el('b', '', String(d.total || 0)));
    stats.appendChild(document.createTextNode(' 条 · 连续 '));
    stats.appendChild(el('b', '', String(d.streak_days || 0)));
    stats.appendChild(document.createTextNode(' 天 · 本周 '));
    stats.appendChild(el('b', '', String(d.week_count || 0)));
    var days = d.days || [];
    if (!days.length) {
      body.appendChild(el('div', 'rv-empty', '还没有记录。回到对话，说一句今天的事，这里就会长出来。'));
      return;
    }
    days.forEach(function (day) {
      var wrap = el('div', 'rv-day');
      var h = el('div', 'rv-dh');
      h.appendChild(el('span', '', day.label || day.date));
      h.appendChild(document.createTextNode(' · ' + day.items.length + ' 条'));
      wrap.appendChild(h);
      day.items.forEach(function (it) { wrap.appendChild(recRow(it, 'rv-item')); });
      body.appendChild(wrap);
    });
  }
  function rvShift(iso, delta) {
    var t = Date.parse(iso + 'T00:00:00Z');
    if (!isFinite(t)) return iso;
    return new Date(t + delta * 86400000).toISOString().slice(0, 10);
  }
  // 撤销后立刻把这条从回看缓存里拿掉并重画：不用等下一次请求，
  // 免得「撤销了，进今天页记录还在」（2026-11-19 用户实测）。
  function rvDrop(docId) {
    if (!rvCache || !docId) return;
    var gone = false;
    function filt(list) {
      return (list || []).filter(function (it) {
        if (String(it.doc_id) === String(docId)) { gone = true; return false; }
        return true;
      });
    }
    var days = [];
    (rvCache.days || []).forEach(function (d) {
      var items = filt(d.items);
      if (items.length) days.push({ date: d.date, label: d.label, items: items });
    });
    var todayList = filt(rvCache.today_items || []);
    if (!gone) return;
    var set = {};
    days.forEach(function (d) { set[d.date] = 1; });
    var cur = rvCache.today || '';
    if (cur && !set[cur]) cur = rvShift(cur, -1);
    var streak = 0;
    while (cur && set[cur]) { streak++; cur = rvShift(cur, -1); }
    rvCache = {
      ok: true, today: rvCache.today, week_start: rvCache.week_start,
      days: days, today_items: todayList,
      total: Math.max(0, Number(rvCache.total || 1) - 1),
      week_count: Math.max(0, Number(rvCache.week_count || 0) - 1),
      streak_days: streak
    };
    paintRec(rvCache);
    if (reviewModal.classList.contains('on')) rvPaint(rvCache);
  }
  function openReview() {
    if (!activeKey) { setConn('请先输入访问密钥'); return; }
    if (rvCache) rvPaint(rvCache);
    else { $('reviewStats').textContent = '读取中…'; $('reviewBody').textContent = ''; }
    reviewModal.classList.add('on');
    reviewModal.setAttribute('aria-hidden', 'false');
    $('reviewBody').scrollTop = 0;
    if (!rvCache) rvLoad();
  }
  function closeReview() {
    reviewModal.classList.remove('on');
    reviewModal.setAttribute('aria-hidden', 'true');
  }
  $('trecOpen').addEventListener('click', openReview);
  $('reviewClose').addEventListener('click', closeReview);
  reviewModal.addEventListener('click', function (e) { if (e.target === this) closeReview(); });

  // 导入摘抄：粘贴一大段 → 服务端按句切分、去重、入库。
  var quoteImportModal = $('quoteImportModal');
  function openQuoteImport() {
    $('quoteImportStatus').textContent = '';
    $('quoteImportText').value = '';
    quoteImportModal.classList.add('on');
    quoteImportModal.setAttribute('aria-hidden', 'false');
    setTimeout(function () { $('quoteImportText').focus(); }, 50);
  }
  function closeQuoteImport() {
    quoteImportModal.classList.remove('on');
    quoteImportModal.setAttribute('aria-hidden', 'true');
  }
  function saveQuoteImport() {
    var box = $('quoteImportText'), st = $('quoteImportStatus'), btn = $('quoteImportSave');
    var text = String(box.value || '').trim();
    if (!text) { st.textContent = '先粘贴一段摘抄。'; return; }
    btn.disabled = true; btn.textContent = '分句保存中…'; st.textContent = '';
    post('quotes/import', { text: text }).then(function (d) {
      btn.disabled = false; btn.textContent = '分句保存';
      if (!d || !d.ok) { st.textContent = '导入失败：' + ((d && d.code) || '稍后再试'); return; }
      var msg;
      if (!d.added && d.duplicate) msg = '没有新句子；重复的已跳过 ' + d.duplicate + ' 句';
      else {
        msg = '已导入 ' + Number(d.added || 0) + ' 句';
        if (d.duplicate) msg += ' · 跳过重复 ' + d.duplicate + ' 句';
        var skipped = Number(d.tooShort || 0) + Number(d.tooLong || 0);
        if (skipped) msg += ' · 跳过太短/太长 ' + skipped + ' 句';
        if (d.truncated) msg += ' · 超过 300 句只取前 300';
      }
      st.textContent = msg;
      box.value = '';
      tLoad();
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = '分句保存';
      st.textContent = '导入失败：' + ((e && e.message) || '稍后再试');
    });
  }
  $('quoteImportBtn').addEventListener('click', openQuoteImport);
  $('quoteImportClose').addEventListener('click', closeQuoteImport);
  $('quoteImportCancel').addEventListener('click', closeQuoteImport);
  $('quoteImportSave').addEventListener('click', saveQuoteImport);
  quoteImportModal.addEventListener('click', function (e) { if (e.target === this) closeQuoteImport(); });

  btnToday.addEventListener('click', function () { tShow(!tpage.classList.contains('on')); });
  // 确认 / 几件事 默认折叠，点标题展开（iOS 分组卡的展开手感）
  function tFold(secId, btnId) {
    var sec = $(secId), b = $(btnId);
    if (!sec || !b) return;
    b.addEventListener('click', function () {
      var open = !sec.classList.contains('open');
      sec.classList.toggle('open', open);
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  tFold('tcardSec', 'tcardToggle');
  tFold('tintSec', 'tintToggle');
  tFold('tdecSec', 'tdecToggle');
  tFold('tgapSec', 'tgapToggle');
  tFold('teventSec', 'teventToggle');
  document.getElementById('tHealthUpload').addEventListener('click', function () { openHealthShortcut(); });
  // 从 Shortcuts 传完数据回到页面时，今天页自动重读一次（只读，不触发上传）。
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && $('tpage') && $('tpage').classList.contains('on')) tLoad();
  });

  // ---------- 启动 ----------
  if (activeKey) {
    connect();
    exLoad();
    tLoad();
    // 启动即空白新会话：pullSession 已从启动流程移除（2026-11-22），旧对话走「对话记录」。
  } else {
    setConn('未连接，请先输入访问密钥');
    openDrawer(setDrawer);
  }
})();
</script>
<script type="text/javascript">(function(){try{if(!/[?&]ruler=1/.test(location.search))return;var b=document.createElement('div');b.style.cssText='position:fixed;left:0;top:0;bottom:0;width:96px;z-index:99998;pointer-events:none;';for(var i=0;i<=16;i++){var y=i*10,mj=(i%5===0);var ln=document.createElement('div');ln.style.cssText='position:absolute;left:0;top:'+y+'px;width:'+(mj?'44px':'22px')+'px;height:0;border-top:1px solid '+(mj?'#e5484d':'rgba(229,72,77,.45)');b.appendChild(ln);if(mj){var t=document.createElement('span');t.textContent=y+'px';t.style.cssText='position:absolute;left:46px;top:'+(y-6)+'px;font:10px ui-monospace,monospace;color:#e5484d;';b.appendChild(t);}}document.body.appendChild(b);}catch(e){}})();</script>
</body>
</html>`;

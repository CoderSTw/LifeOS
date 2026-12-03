// LifeOS · P1-3 Service Worker（Web Push 接收端）
// 本文件导出的是「下发给浏览器的 SW 源码字符串」，不是被 bundler 打包的业务代码。
// 路由：GET /m/sw.js（scope=/m/，与 manifest start_url=/m 同域同级）。
//
// 行为：
//   · push 事件：解密载荷（浏览器自动）→ 解析 {title,body,url,tag} → showNotification。
//   · notificationclick：聚焦已有 LifeOS 标签页，没有就打开 url。
//   · 不做缓存：LifeOS 页面必须永远拿最新（离线缓存与自愈构建号机制冲突）。
//   · SW 里绝不放任何密钥/订阅凭据。

export const SW_PUSH_JS = String.raw`
'use strict';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {
    try { data = { title: 'LifeOS', body: event.data ? event.data.text() : '' }; } catch (e2) {}
  }
  var title = String(data.title || 'LifeOS');
  var body = String(data.body || '');
  var options = {
    body: body,
    tag: String(data.tag || 'lifeos'),
    data: { url: String(data.url || '/m') },
    icon: '/m/icon-192.png',
    badge: '/m/icon-192.png'
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || '/m';
  event.waitUntil((async function () {
    var list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (var i = 0; i < list.length; i++) {
      try {
        var u = new URL(list[i].url);
        if (u.origin === self.location.origin) { await list[i].focus(); return; }
      } catch (e) {}
    }
    await self.clients.openWindow(target);
  })());
});
`;

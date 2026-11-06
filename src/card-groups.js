// 待确认卡的分组：纯函数，浏览器内联脚本与单元测试共用同一份源码。
// 2026-11-06 重设计：同一次、同一份材料来的卡收成一组，不再一条条平铺刷屏。
//
// 注意：这两个函数会用 toString() 注入 MOBILE_HTML 的 <script> 里，
// 因此必须自包含 —— 只依赖参数与内置对象，不引用任何模块级变量、不用模板字符串。

export function cardGroupLabel(kind) {
  if (kind === 'user_report') return '我标记了不对';
  if (kind === 'fact_slice') return '我的原话';
  if (kind === 'date_ambiguity') return '日期有歧义';
  if (kind === 'ui_change') return '界面改动';
  return '待确认';
}

export function groupConfirmCards(cards) {
  var groups = [];
  var byKey = Object.create(null);
  for (var i = 0; i < cards.length; i++) {
    var c = cards[i] || {};
    var kind = String(c.kind || 'other');
    var src = String(c.doc_path || '').split(/[\\/]/).pop().replace(/\.md$/, '');
    var day = String(c.created_at || '').slice(0, 10);
    var key = kind + '|' + src + '|' + day;
    if (!byKey[key]) {
      byKey[key] = {
        key: key, label: cardGroupLabel(kind), kind: kind,
        src: src, day: day, cards: []
      };
      groups.push(byKey[key]);
    }
    byKey[key].cards.push(c);
  }
  return groups;
}

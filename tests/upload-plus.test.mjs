// 手机上传入口改造：＋按钮可见、相机/照片/文件三项、按字节切片、设置板块退役。纯静态断言，零 D1。
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_HTML } from "../src/mobile-page.js";

test("＋按钮在可见的 composer-toggles 里，不在隐藏的 ctrlrow", () => {
  const toggles = MOBILE_HTML.match(/<span class="composer-toggles">[\s\S]*?<\/span>/);
  assert.ok(toggles, "composer-toggles 存在");
  assert.match(toggles[0], /id="btnPlus"/, "＋按钮在可见的模式按钮行");
  const ctrlrow = MOBILE_HTML.match(/<div class="ctrlrow">[\s\S]*?<\/div>/);
  assert.ok(ctrlrow, "ctrlrow 仍在");
  assert.doesNotMatch(ctrlrow[0], /btnPlus/, "＋按钮不能再放进 display:none 的 ctrlrow");
});

test("＋菜单是相机/照片/文件，不再有旧分类 sheet 或重复面板", () => {
  assert.doesNotMatch(MOBILE_HTML, /id="catSheet"/, "不再让用户手动选分类");
  assert.doesNotMatch(MOBILE_HTML, /id="catChips"/);
  assert.doesNotMatch(MOBILE_HTML, /id="catCustom"/);
  assert.doesNotMatch(MOBILE_HTML, /id="catGo"/);
  assert.doesNotMatch(MOBILE_HTML, /openCatSheet/);
  assert.doesNotMatch(MOBILE_HTML, /id="plusSheet"/, "旧＋中间面板已退役");
  assert.doesNotMatch(MOBILE_HTML, /openPlusSheet/);
  assert.doesNotMatch(MOBILE_HTML, /sheetRow\('一页小抄'/, "小抄不再进＋面板");
  assert.doesNotMatch(MOBILE_HTML, /sheetRow\('回忆录原版'/, "回忆录原版不再进＋面板");

  assert.match(MOBILE_HTML, /id="plusMenu"/, "新的三项菜单存在");
  assert.match(MOBILE_HTML, /id="cameraInput"[^>]*capture="environment"/, "相机入口直接调后置摄像头");
  assert.match(MOBILE_HTML, /id="photoInput"[^>]*accept="image\/\*"[^>]*multiple/, "照片入口支持多选");
  assert.match(MOBILE_HTML, /id="fileInput"[^>]*accept="\.md,\.txt,\.csv,\.json,\.log"/, "文件入口只收文本类");
  assert.match(MOBILE_HTML, /data-act="camera"/);
  assert.match(MOBILE_HTML, /data-act="photo"/);
  assert.match(MOBILE_HTML, /data-act="file"/);
});

test("＋点开菜单后各自触发对应 input，不再直接替用户选文件", () => {
  const menu = MOBILE_HTML.match(/\$\('btnPlus'\)\.addEventListener\('click',[\s\S]*?\}\);/);
  assert.ok(menu, "btnPlus 仍绑了点击");
  assert.match(menu[0], /plusMenu\.classList\.toggle\('on'\)/, "点＋先展开三项菜单");
  assert.doesNotMatch(menu[0], /\$\('fileInput'\)\.click\(\)/, "不能再跳过菜单直选文件");
  const acts = MOBILE_HTML.match(/plusMenu\.addEventListener\('click',[\s\S]*?\}\);/);
  assert.ok(acts);
  assert.match(acts[0], /\$\('cameraInput'\)\.click\(\)/);
  assert.match(acts[0], /\$\('photoInput'\)\.click\(\)/);
  assert.match(acts[0], /\$\('fileInput'\)\.click\(\)/);
});

test("＋菜单有正确的定位上下文，不会弹到屏幕外看起来没反应", () => {
  const dockRule = MOBILE_HTML.match(/\.dock\{[\s\S]*?\}/);
  assert.ok(dockRule, ".dock 样式存在");
  assert.match(dockRule[0], /position:relative/, "＋菜单以 .dock 为 absolute 参照，不能参照整个 #app");
  const dockHtml = MOBILE_HTML.match(/<div class="dock">[\s\S]*?<div class="composer"/);
  assert.ok(dockHtml, "dock 容器存在");
  assert.match(dockHtml[0], /id="plusMenu"/, "plusMenu 必须在 dock 内");
  const menuRule = MOBILE_HTML.match(/\.plus-menu\{[\s\S]*?\}/);
  assert.ok(menuRule, ".plus-menu 样式存在");
  assert.match(menuRule[0], /bottom:calc\(100% \+ 10px\)/, "菜单应浮在 dock 上方");
});

test("设置里的数据增补板块已退役，无残留字段引用", () => {
  assert.doesNotMatch(MOBILE_HTML, /id="uploadFold"/);
  assert.doesNotMatch(MOBILE_HTML, /id="upCategory"/);
  assert.doesNotMatch(MOBILE_HTML, /id="upOccurred"/);
  assert.doesNotMatch(MOBILE_HTML, /id="upStatus"/);
  assert.doesNotMatch(MOBILE_HTML, /id="upPick"/);
});

test("切片按字节算，对齐后端 1.5MB 上限（中文按字符切必失败）", () => {
  assert.match(MOBILE_HTML, /chunkByBytes\(text, 1200000\)/, "上限 1.2MB，给后端 1.5MB 留余量");
  assert.match(MOBILE_HTML, /enc\.encode\(ch\)\.length/, "逐字符算 UTF-8 字节");
  assert.doesNotMatch(MOBILE_HTML, /var CH = 800000/, "旧按字符切必须删掉");
});

test("上传状态用全局 toast 与顶部横幅，不依赖已删的板块元素", () => {
  assert.match(MOBILE_HTML, /report\('正在送入 '/);
  const fn = MOBILE_HTML.match(/function uploadFiles\(files\)[\s\S]*?\n  \}/);
  assert.ok(fn, "uploadFiles 函数存在");
  assert.doesNotMatch(fn[0], /st\.textContent/, "uploadFiles 内不能引用已删的 upStatus");
  assert.match(fn[0], /post\('intake\/create'/, "文件入口走统一 intake 管线");
});

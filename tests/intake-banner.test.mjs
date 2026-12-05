// 手机上传统一入口的 UI 契约：顶部横幅、三项菜单、统一云端识别、确认时核对。
// 纯静态断言，零 D1、零模型、零网络。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MOBILE_HTML } from "../src/mobile-page.js";

const html = MOBILE_HTML;
const kit = fs.readFileSync(new URL("../src/lifeos-kit.js", import.meta.url), "utf8");
const index = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

test("全局横幅最高层级、确认后消失、手机电脑共用", () => {
  assert.match(html, /id="intakeBanner"/);
  assert.match(html, /\.intake-banner\{[\s\S]*?position:fixed[\s\S]*?z-index:120/);
  assert.match(html, /\.intake-banner\.on\{display:flex\}/);
  assert.match(html, /b\.classList\.remove\('on', 'lv-err', 'lv-wait', 'lv-ask'\)/, "无待办时隐藏（U-041 三档淡色）");
  assert.match(html, /document\.body\.classList\.add\('has-intake-banner'\)/);
  assert.match(html, /body\.has-intake-banner #chat/, "内容区给横幅让位");
  assert.match(html, /max-width:740px/, "电脑端限宽居中");
});

test("横幅读统一状态，15 秒轮询，点确认打开确认弹窗", () => {
  assert.match(html, /kit\('intake\/status'\)/);
  assert.match(html, /setInterval\(function \(\) \{ if \(!document\.hidden\) refreshIntakeStatus\(\); \}, 15000\)/);
  assert.match(html, /id="intakeModal"/);
  assert.match(html, /post\('intake\/confirm'/);
  assert.match(html, /intakeItemsForModal\.map/);
  // 直接断言行为：菜单默认取 AI 建议值，不靠页面里偶然出现的「建议：」字样
  assert.match(html, /intakeChoice\[it\.intake_id\] = it\.suggested_type \|\| 'other'/, "默认选中 AI 建议");
});

test("所有照片统一走云端识别，本地只做压缩，原图不落任何存储", () => {
  assert.match(html, /function prepareImage\(blob\)/);
  assert.match(html, /createImageBitmap\(blob, \{ imageOrientation: 'from-image' \}\)/);
  assert.match(html, /cv\.toBlob/);
  assert.match(html, /function blobToDataUri\(blob\)/);
  assert.match(html, /var prepared = await prepareImage\(f\)/);
  assert.match(html, /var dataUri = await blobToDataUri\(prepared\)/);
  assert.match(html, /post\('intake\/analyze', \{ image: dataUri, mode: 'auto' \}\)/);
  assert.match(html, /var payload = \{[\s\S]*?source_kind: 'image_ocr'/);
  assert.match(html, /post\('intake\/create', payload\)/);
  assert.doesNotMatch(html, /post\('intake\/create'[\s\S]*?blob:/, "不把图片 blob 放进创建请求");
  assert.doesNotMatch(html, /FormData\(\)[\s\S]*?append\(['"]image/, "不走图片上传表单");
});

test("iPhone 相机 HEIC 必须有 img 解码兜底，且只压缩一次", () => {
  assert.match(html, /function imageElementToJpeg\(blob\)/);
  assert.match(html, /new Image\(\)/);
  assert.match(html, /URL\.createObjectURL\(blob\)/);
  assert.match(html, /URL\.revokeObjectURL\(url\)/);
  assert.match(html, /createImageBitmap\(blob, \{ imageOrientation: 'from-image' \}\)[\s\S]*?catch\(function \(\) \{ return imageElementToJpeg/);
  assert.match(html, /var prepared = await prepareImage\(f\);[\s\S]{0,200}blobToDataUri\(prepared\)/);
});

test("识别失败原因进横幅和 toast，不再静默吞掉", () => {
  assert.match(html, /function ocrErrorText\(e\)/);
  assert.match(html, /vision_empty\|vision_bad_format\|vision_not_recognizable/);
  assert.match(html, /云端识别繁忙，稍后重试/);
  assert.match(html, /云端识别暂不可用，稍后重试/);
  assert.match(html, /检查网络后重试/);
  assert.match(html, /lastOcrError = ocrErrorText\(e\)/);
  assert.match(html, /tToast\('第 ' \+ \(i \+ 1\) \+ ' 张：' \+ lastOcrError\)/);
  assert.match(html, /sub: lastOcrError \+ ' · 原图已丢弃'/);
});

test("识别结果必须看得见：成功进待确认，失败留本地横幅且档案库给待确认角标", () => {
  assert.match(html, /var localIntakeNotice = null/, "失败项不入库，本地也要留住最近一次结果");
  assert.match(html, /else if \(fail \|\| localIntakeNotice\) \{/, "后端无待办时仍显示本地失败原因（U-041 失败红档）");
  assert.match(html, /\$\('intakeBannerGo'\)\.textContent = go/, "横幅按钮文案随提醒类型变（去确认/重拍/去回答）");
  assert.match(html, /else if \(localIntakeNotice\) \{ localIntakeNotice = null; renderIntakeBanner\(\); \}/);
  assert.match(html, /localIntakeNotice = failed \? \{/);
  assert.match(html, /'待确认 ' \+ pendingCount/, "档案库导入素材组直接显示待确认数");
  assert.match(html, /arcGroupOpen\.raw = true;[\s\S]{0,160}expanded\['手机上传'\] = true;/);
  assert.match(html, /closeIntakeModal\(\);[\s\S]{0,120}localIntakeNotice = null;/);
});

test("确认弹窗正文优先，并提供准确/我要改", () => {
  assert.doesNotMatch(html, /id="intakeModalHint"/, "不再写说明性文字");
  assert.match(html, /#intakeModal \.modal-body\{white-space:normal/, "去掉 pre-wrap 带来的空白行");
  assert.match(html, /id="intakeModal"[\s\S]*?<div class="modal-body"><div id="intakeModalList"><\/div><\/div>/);
  assert.match(html, /\.im-body\{[\s\S]*?white-space:pre-wrap/, "识别正文保留换行");
  assert.match(html, /renderIntakeModalItems\(previews, loading\)/);
  assert.match(html, /post\('intake\/preview', \{[\s\S]*?intake_ids/);
  assert.match(html, /内容准确吗/);
  assert.match(html, /'我要改'/);
  assert.match(html, /'准确'/);
  assert.match(html, /var ta = document\.createElement\('textarea'\)/);
  assert.match(html, /note: '已人工修正'/);
  // 2026-12-02 令牌 v2.0：16px 走 --fs-15（iOS 只对 <16px 放大页面，这里必须显式写 16px 的值，
  // 所以 .im-edit 单独保留裸值并在测试里钉死，不允许被令牌档位吸走缩小）
  assert.match(html, /\.im-edit\{[\s\S]*?font-size:16px/, "iOS 聚焦不缩放（必须 ≥16px，不许改令牌）");
  assert.doesNotMatch(html, /box\.appendChild\(el\('div', 'im-title', it\.title/, "文件名不能再当主内容");
});

test("识别失败项能在弹窗里直接删除，删掉后能重拍", () => {
  assert.match(html, /post\('intake\/discard', \{ intake_id: intakeId \}\)/);
  assert.match(html, /function discardIntakeItem\(intakeId\)/);
  assert.match(html, /window\.confirm\('删除这条？原图没有保存，删掉后重新拍一张就行。'\)/);
  assert.match(html, /var delBtn = el\('button', 'im-del', '删除'\)/);
  assert.match(html, /x\.status === 'waiting_confirm' \|\| x\.status === 'failed'/, "失败项也能进弹窗删掉");
  assert.match(html, /tToast\('已删除，可以重新拍照'\)/);
  assert.match(html, /confirmBtn\.style\.display = hasWaiting \? '' : 'none'/, "只剩失败项时不显示确认归档");
  assert.match(kit, /action === "intake\/discard"/);
});

test("确认弹窗重做：卡片紧凑、正文优先、删除在右上角", () => {
  assert.match(html, /#intakeModal \.modal-card\{width:min\(94vw,520px\)/);
  assert.match(html, /#intakeModal \.modal-body\{white-space:normal;padding:12px/);
  assert.match(html, /\.im-item\{position:relative;border:1px solid var\(--line\);border-radius:var\(--r-14\)/);
  assert.match(html, /\.im-top\{display:flex;align-items:center;justify-content:space-between/);
  assert.match(html, /\.im-del\{[^}]*color:var\(--red\)/);
  assert.match(html, /状态Label|stateLabel/, "小字只标来源和状态，不写说明性文字");
  // 2026-12-01：确认归档原来是 class="primary"，可全站根本没有 .primary 规则，渲染出来是个系统灰按钮。
  // 改成 .btn 之后才拿到蓝底白字的主动作样式（和「AI 分句」同一套）。
  assert.match(html, /id="intakeConfirmBtn" class="btn" type="button">确认归档/);
  assert.ok(!/class="primary"/.test(html), "不能再用没有样式定义的 primary 类名");
});

test("识别结果带摘要与自由关键词，写进 md 块头", () => {
  assert.match(html, /if \(vr\.summary\) payload\.summary = vr\.summary/);
  assert.match(html, /if \(vr\.keywords\) payload\.keywords = vr\.keywords/);
  assert.match(html, /suggestedType = 'food'/);
  assert.match(html, /payload\.suggested_type = suggestedType/);
  assert.match(kit, /action === "intake\/analyze"/);
  assert.match(kit, /action === "intake\/reanalyze"/);
  assert.match(kit, /action === "note\/save"/);
});

test("处理完给确切反馈；改分类可就地重新识别；原图只在内存暂存到确认", () => {
  assert.match(html, /var intakeImageCache = \{\}/);
  assert.match(html, /intakeImageCache\[created\.intake_id\] = prepared/);
  assert.match(html, /识别到文字，已存到手机上传\/待确认/);
  assert.match(html, /识别到饭菜和热量区间，已存到手机上传\/待确认/);
  assert.match(html, /已存入 ' \+ path/);
  assert.match(html, /要按饭菜重新识别吗/);
  assert.match(html, /post\('intake\/reanalyze'/);
  assert.match(html, /items\.forEach\(function \(x\) \{ delete intakeImageCache\[x\.intake_id\]; \}\)/);
  assert.doesNotMatch(html, /intakeImageCache\[[\s\S]{0,120}(?:localStorage|sessionStorage|indexedDB)/);
});

test("扫描相册/相机期间页面被系统杀掉，回来后横幅必须说清楚，不能凭空消失", () => {
  // iPhone PWA 实测 2026-11-30：点相机/相册后 iOS 可能杀掉页面，识别请求根本没发出去。
  assert.match(html, /var intakeBusy = false/, "上传进行中要有状态位");
  assert.match(html, /function markUploadPending\(\)/, "打开选择器前落本地标记");
  assert.match(html, /localStorage\.setItem\(UPLOAD_MARKER_KEY/);
  assert.match(html, /function clearUploadMarker\(\)/);
  assert.match(html, /if \(act === 'camera' \|\| act === 'photo' \|\| act === 'file'\) \{[\s\S]{0,200}markUploadPending\(\)/);
  assert.match(html, /上次照片没传完/, "重载后明确告知没传完，不静默");
  assert.match(html, /原图没有保存，请重新拍照或选照片/);
  assert.match(html, /Date\.now\(\) - markerAt < 10 \* 60 \* 1000/, "过期标记自动清理");
});

test("轮询不许冲掉进行中的进度横幅", () => {
  assert.match(html, /if \(!intakeBusy\) renderIntakeBanner\(\)/, "识别中轮询不覆盖本地横幅");
  assert.match(html, /if \(!list\.length\) \{ clearUploadMarker\(\); return; \}\s*intakeBusy = true;/);
  assert.match(html, /intakeBusy = false;[\s\S]{0,40}clearUploadMarker\(\)/);
});

test("照片被判重复时明说，不再静默当成功", () => {
  assert.match(html, /if \(created && created\.skipped\) \{[\s\S]{0,200}throw new Error\('这份内容之前已经上传过/);
});

test("随手记双写：2026-12-05 起记录模式不双写（只留 inbox 一份），问句与回忆仍不进来", () => {
  assert.match(html, /function looksLikeNote\(text\)/);
  assert.match(html, /if \(!aiMode && inputMode !== 'record' && looksLikeNote\(text\)\)/);
  assert.match(html, /kit\('note\/save'/);
  assert.match(html, /source: '对话'/);
  assert.match(html, /if \(memoMode\) \{/, "回忆模式独立通道仍在");
  assert.match(html, /memoir\/say/, "口述回忆录仍独立");
});

# LifeOS V5 第 2 步 · 免费资源管理报告

日期 2026-11-01　版本 `0.9.1-resourcecatalog`　提交 `ff3daf4`+`97ed662`　部署 `c269b103-4a61-4b46-afd8-b6d51e787475`

## 完成情况

新增 `src/ai-resources.js` 与 `lifeos_ai_resource` 表（迁移 0013，只存管理元数据，不含凭据与档案）。收录 8 项，分 A 官方免费、B 官方签到、C 第三方中转、D 社区情报、P 官方付费。Workers AI 仅关联第 1 步已有绑定，未重复接入。

额度按来源分级：`provider_api`／`local_usage`／`manual`／`estimated`／`unknown`。只有供应商实测才显示精确剩余；本地统计带"仅统计经过 Gateway 的调用"说明；估算与未知不填剩余值。

接口：`/m/api/ai/resources`（列表+图例+隔离自检）、`/ai/reminders`、`/ai/resources/quota`、`/ai/resources/claim`。

## 核实结果

有官方依据的只有两项：Workers AI 10000 neurons/天、OpenRouter `:free` 在余额<10 credits 时 20 次/分、50 次/天。Groq 官方文档返回 403、Cerebras 重定向到聊天页，智谱/硅基流动/阿里百炼未逐项取到条款——这 6 项全部标 `unverified`，额度留空，不引用博客数字。

**B 类为空**：没有任何一家找到官方签到或赠送额度的可靠依据，因此不编造周期与奖励，只做提醒与官方入口。自动化领取全部关闭（无一满足"官方允许自动化且不需共享凭据"）。

## 隔离

档案权限唯一真相源改为资源目录，模型池按目录推导，目录缺项 fail closed。C/D 与未核实资源强制 `archive_allowed=0`、`kv_context_allowed=0`。第三方提供商即使配了 Key 也不在模型池中。

## 验证

离线单测 40 项通过（本步新增 13 项）；真实接口 13 项检查全通过（列表、分类、待核实识别、额度不编造、来源可区分、第三方无权限、隔离自检、额度录入、领取不推算周期、提醒声明、Gateway 无回归、不走 Pro、无密钥外泄）；既有功能回归 9 项通过。档案零改动：事件 126／人物 42／文档 405／Inbox 6。测试写入的额度已清除，目录回到种子状态。

## 遗留与下一步

第三方额度需你在控制台核对后用 `/ai/resources/quota` 录入（标"人工录入"）；neuron 余量未折算；管理界面留到第 3 步 UI 2.0 一并做，本步只给接口。下一步：第 3 步。

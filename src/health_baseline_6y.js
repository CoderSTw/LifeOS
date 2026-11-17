// 本人六年（2020-10 ~ 2026-10）纵向健康基线，来源：reports/health/_data/health_baseline.json（2026-11-15 定版）。
// robust 基线口径：median 与 MAD 分位数（缺失≠0；多源去重；睡眠按夜分组）。
// 用途：health.js buildAnalysisPrompt 注入 personal_baseline_6y，让每日 AI 洞察用「个人正常范围」判断，而不是通用范围。
export const HEALTH_BASELINE_6Y = {
  resting_hr: { median: 77, p05: 67, p95: 85, n: 2094 },
  hrv_ms: { median: 37.78, p05: 26.91, p95: 52.5, n: 2142 },
  hr_min: { median: 61, p05: 50, p95: 68, n: 2144 },
  resp_rate: { median: 13.69, p05: 12.53, p95: 15.63, n: 1769 },
  spo2_pct: { median: 97.0, n: 1600 },
  sleep_total_min: { median: 437, p05: 319.5, p95: 566, n: 1979 },
  sleep_deep_min: { median: 44, p05: 19, p95: 80.5, n: 1343 },
  sleep_rem_min: { median: 74, p05: 29.5, p95: 135.6, n: 1348 },
  bed_min: { median: 1442, p05: 1355, p95: 1551, n: 1957 },
  steps: { median: 6567, p05: 1341, p95: 12666, n: 2181 },
  exercise_min: { median: 28, p05: 2, p95: 65, n: 2052 },
  vo2max: { median: 33.06, p05: 30.98, p95: 35.6, n: 107 },
  note: "连续 2 天越过 p95/p05 视为偏离六年个人基线。本人历史规律：呼吸频率与夜间最低心率是最灵敏的生病前哨；92% 的病第 3 天见分晓；病程一般 2-3 天。"
};

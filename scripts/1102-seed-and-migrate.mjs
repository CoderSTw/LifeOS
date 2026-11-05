// 1102 · 播种一个可用的 admin 凭证（走 V6 权威写路径），并把 0017 置顶迁移打到生产。
// 安全：只把 SHA-256 写进 D1；明文 token 仅落到 .dev.vars.1102（已被 .gitignore 的 .dev.vars.* 排除）。
// 用法：node scripts/1102-seed-and-migrate.mjs
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const W = "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js";
const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const NOW = new Date().toISOString().replace(/\.\d{3}Z$/, ".000Z");

function d1File(label, sqlText) {
  const f = path.join(CWD, ".wrangler", "tmp", "1102-" + label + ".sql");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, sqlText, "utf8");
  const out = execFileSync(process.execPath,
    [W, "d1", "execute", "lifeos-mvp-db", "--remote", "-c", "wrangler.production.jsonc",
     "--json", "--file=" + f],
    ({ cwd: CWD, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));
  const j = JSON.parse(out.slice(out.indexOf("[")));
  const errs = j.filter((x) => x && x.error).map((x) => x.error.text);
  const meta = j.map((x) => (x.meta && x.meta.changes)).filter((v) => v != null);
  fs.rmSync(f, { force: true });
  return { ok: errs.length === 0, errors: errs, changes: meta, results: j.map((x) => x.results).flat() };
}

// 1) 0017 置顶列
const mig = fs.readFileSync(path.join(CWD, "migrations", "0017_memoir_pin.sql"), "utf8");
const r1 = d1File("0017", mig);
console.log("0017 迁移：", r1.ok ? "成功" : "失败 " + JSON.stringify(r1.errors));

// 2) 新 admin 凭证（不撤销既有的 generation 1，避免打断用户已保存的令牌）
const b = crypto.randomBytes(32);
const secret = "lc_" + b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hash = crypto.createHash("sha256").update(secret, "utf8").digest("hex");
const prefix = secret.slice(0, 12);
const seedSql =
  "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) " +
  "VALUES ('cred_1102admin01','admin-console','" + hash + "','" + prefix + "',2,'active','" + NOW + "','2027-11-02T00:00:00.000Z');";
const r2 = d1File("seed", seedSql);
console.log("凭证播种：", r2.ok ? "成功（前缀 " + prefix + "，服务端只存哈希）" : "失败 " + JSON.stringify(r2.errors));

if (r2.ok) {
  const f = path.join(CWD, ".dev.vars.1102");
  fs.writeFileSync(f,
    "# 1102 播种的 admin 令牌（本地保存，勿提交、勿粘贴进报告/日志/前端）\n" +
    "LIFEOS_ADMIN_TOKEN=" + secret + "\n", { mode: 0o600 });
  console.log("明文已写入 .dev.vars.1102（0600，git 已忽略）");
}

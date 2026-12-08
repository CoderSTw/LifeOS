// 生成「口令离线备份卡」：把解密口令渲染成可打印的一页纸，供 Owner 手工抄写/打印后
// 存到与本机不同的物理位置（抽屉 / U 盘 / 密码管理器）。
//
// 为什么需要它（2026-12-08）：
//   远端 GitHub 上全是 AES256 密文，解密口令只有本机 C:\Users\13071\.lifeos\backup_pass.txt 一份。
//   本机一旦损坏/丢失，GitHub 上的全部备份就变成永久不可解的密文——备份等于没有。
//   「异地备份」这件事只做了一半：副本异地了，钥匙没异地。
//
// 安全约定：
//   - 口令本体**不写进本仓库、不写进任何云端位置**，只输出到本地控制台 / 可选文件；
//   - 默认只打印到终端，由 Owner 自己决定抄到哪里；
//   - 卡片上会带校验信息（口令指纹 + 最新备份的 sha256），日后核对用；
//   - 若指定 --out 写文件，会同时提示该文件用完即删。
//
// 用法：
//   node scripts/print_passphrase_card.mjs              # 打印到终端
//   node scripts/print_passphrase_card.mjs --out 卡.txt  # 另存到文件（用完请删）
//   node scripts/print_passphrase_card.mjs --fingerprint # 只打印指纹，不显示口令本体

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const PASS_FILE = path.resolve(process.env.LIFEOS_BACKUP_PASS || "C:/Users/13071/.lifeos/backup_pass.txt");

if (!fs.existsSync(PASS_FILE)) {
  console.error("口令文件不存在：" + PASS_FILE);
  console.error("若本机已损坏，需要用 restore_drill 之外的途径重新生成；远端旧密文将无法解密。");
  process.exit(1);
}
const pass = fs.readFileSync(PASS_FILE, "utf8").trim();

// 口令指纹：SHA-256 前 16 位，日后核对「是不是同一把钥匙」，不泄露口令本身
const fingerprint = crypto.createHash("sha256").update(pass).digest("hex").slice(0, 16);

// 最新备份的 sha256，便于日后比对
let latest = null;
try {
  const lj = JSON.parse(fs.readFileSync(path.join(BASE, "latest.json"), "utf8"));
  latest = { backup_id: lj.backup_id, sql_sha256: lj.sql_sha256 };
} catch {}

const args = process.argv.slice(2);
if (args.includes("--fingerprint")) {
  console.log("口令指纹（SHA-256 前 16 位）：" + fingerprint);
  console.log("口令文件：" + PASS_FILE);
  process.exit(0);
}

const line = "─".repeat(64);
const card = [
  line,
  "  LifeOS 备份解密口令 · 离线备份卡",
  line,
  "",
  "  生成时间：" + new Date().toISOString(),
  "  口令指纹（核对用）：" + fingerprint,
  "  口令文件原位：" + PASS_FILE,
  latest ? "  最新备份 sha256：" + latest.sql_sha256 : "",
  latest ? "  最新备份 id：" + latest.backup_id : "",
  "",
  "  ┌──────────────────────────────────────────────────────────┐",
  "  │  解密口令（GPG symmetric / AES256）                        │",
  "  │                                                          │",
  "  │  " + pass.padEnd(58) + "│",
  "  │                                                          │",
  "  └──────────────────────────────────────────────────────────┘",
  "",
  "  这张卡请手工抄到以下任一位置（与本机**不同**的物理位置）：",
  "    1. 打印后锁进抽屉 / 保险箱",
  "    2. 存 U 盘，物理放到别处",
  "    3. 存进密码管理器（1Password / Bitwarden / KeePass）的安全备注",
  "",
  "  切勿放进 OneDrive / 微信收藏 / 代码仓库——那等于把钥匙和锁放同一个柜子。",
  "",
  "  核对方法：node scripts/print_passphrase_card.mjs --fingerprint",
  "  恢复方法：见 docs/BACKUP_RECOVERY.md",
  line
].filter((x) => x !== "");

const out = card.join("\n");
console.log(out);
console.log();

const outArg = args.includes("--out") ? args[args.indexOf("--out") + 1] : null;
if (outArg) {
  const p = path.resolve(outArg);
  fs.writeFileSync(p, out + "\n", "utf8");
  console.log("已写入：" + p);
  console.log("⚠️  这份文件含明文口令，抄写/转移完成后请立即删除它。");
}

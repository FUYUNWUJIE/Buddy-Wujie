// 把客户端内置的更新源地址对齐到当前 GitHub 仓库，供 GitHub Actions 在构建前调用。
//
// 背景：tauri.conf.json 的 updater endpoints、update.rs / update.ts 的
// GITHUB_OWNER/GITHUB_REPO 都是编译期常量，写死为 buddyswitch/buddyswitch。
// 若维护者把仓库建在别处，"检查更新"就会指向错误/404 地址。
// 本脚本读取 GitHub Actions 注入的 GITHUB_REPOSITORY（= owner/repo），
// 精确替换这三处常量，让 push 到任意仓库都能自动对齐。
//
// 幂等：内容已一致时不写盘。本地未设置 GITHUB_REPOSITORY 时直接跳过。
// 用法：GITHUB_REPOSITORY=owner/repo node scripts/pin-repo.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const slug = process.env.GITHUB_REPOSITORY || "";
if (!slug || !slug.includes("/")) {
  console.log("[pin-repo] GITHUB_REPOSITORY not set, keep defaults");
  process.exit(0);
}
const [owner, repo] = slug.split("/");
if (!owner || !repo) {
  console.error("[pin-repo] invalid GITHUB_REPOSITORY:", slug);
  process.exit(1);
}
console.log(`[pin-repo] pin updater endpoints -> ${owner}/${repo}`);

function replace(file, pairs) {
  const p = path.join(root, file);
  let s = fs.readFileSync(p, "utf8");
  const before = s;
  for (const [from, to] of pairs) {
    s = s.split(from).join(to);
  }
  if (s !== before) {
    fs.writeFileSync(p, s);
    console.log(`[pin-repo] updated ${file}`);
  } else {
    console.log(`[pin-repo] ${file} already aligned`);
  }
}

replace("src-tauri/tauri.conf.json", [
  ["github.com/buddyswitch/buddyswitch/", `github.com/${owner}/${repo}/`],
]);
replace("crates/wb-switch-core/src/modules/update.rs", [
  ['pub const GITHUB_OWNER: &str = "buddyswitch";', `pub const GITHUB_OWNER: &str = "${owner}";`],
  ['pub const GITHUB_REPO: &str = "buddyswitch";', `pub const GITHUB_REPO: &str = "${repo}";`],
]);
replace("src/lib/update.ts", [
  ['export const GITHUB_OWNER = "buddyswitch";', `export const GITHUB_OWNER = "${owner}";`],
  ['export const GITHUB_REPO = "buddyswitch";', `export const GITHUB_REPO = "${repo}";`],
]);
